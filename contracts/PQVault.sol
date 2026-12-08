// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { PQVerifier } from "./PQVerifier.sol";
import { PQKeyStore } from "./PQKeyStore.sol";

interface IERC20 { function transfer(address to, uint256 amount) external returns (bool); }

/// @notice A smart account that moves funds only on an ML-DSA-65 signature from its owner key.
/// Anyone may submit a signed action and pay its gas; the signature fixes the target, value, calldata,
/// the gas the call gets, the nonce, the chain, this vault and a deadline. An optional agent session lets
/// an ordinary key spend one asset up to a daily limit until an expiry.
contract PQVault {
  PQVerifier public immutable VERIFIER;
  PQKeyStore public immutable KEYS;

  address public keyPointer; // the owner's 1,952-byte public key, stored as contract code
  bytes32 public keyHash;    // keccak256 of that key
  uint256 public nonce;

  struct Session { address agent; uint64 expiry; address token; uint32 day; uint128 dailyLimit; uint128 spent; }
  Session public session;

  bytes32 public constant EXECUTE_TYPEHASH =
    keccak256("Execute(address to,uint256 value,bytes data,uint256 callGas,uint256 nonce,uint256 deadline)");
  bytes32 public constant MESSAGE_TYPEHASH = keccak256("Message(bytes32 hash)");
  bytes32 private constant DOMAIN_TYPEHASH =
    keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

  event Executed(uint256 indexed nonce, address indexed to, uint256 value);
  event ExecutionFailed(uint256 indexed nonce, address indexed to, bytes reason);
  event KeyRotated(bytes32 indexed oldKeyHash, bytes32 indexed newKeyHash, address pointer);
  event SessionSet(address indexed agent, address token, uint256 dailyLimit, uint256 expiry);
  event Spent(address indexed agent, address indexed to, address token, uint256 amount);
  event Received(address indexed from, uint256 amount);

  uint256 public constant MAX_DATA = 32_768;

  error Expired();
  error BadSignature();
  error NotEnoughGas();
  error CallFailed(bytes reason);
  error OnlySelf();
  error NotSession();
  error SessionExpired();
  error OverDailyLimit();
  error TransferFailed();
  error BadKey();
  error DataTooLarge();

  constructor(PQVerifier verifier, address pkPointer) {
    VERIFIER = verifier;
    KEYS = verifier.KEYS();
    bytes memory pk = KEYS.loadKey(pkPointer);
    if (pk.length != 1952 || _zeroT1(pk)) revert BadKey();
    keyPointer = pkPointer;
    keyHash = keccak256(pk);
  }

  receive() external payable { emit Received(msg.sender, msg.value); }

  modifier onlySelf() { if (msg.sender != address(this)) revert OnlySelf(); _; }

  function domainSeparator() public view returns (bytes32) {
    return keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("Kaeon"), keccak256("1"), block.chainid, address(this)));
  }

  /// EIP-712 digest the owner key signs for execute().
  function executeDigest(address to, uint256 value, bytes calldata data, uint256 callGas, uint256 nonce_, uint256 deadline)
    public view returns (bytes32)
  {
    bytes32 structHash = keccak256(abi.encode(EXECUTE_TYPEHASH, to, value, keccak256(data), callGas, nonce_, deadline));
    return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
  }

  function _ownerSigned(bytes32 digest, bytes calldata sig) internal view returns (bool) {
    return VERIFIER.verifyStored(keyPointer, abi.encodePacked(digest), sig);
  }

  /// Runs one owner-signed call. The nonce is used up either way: if the call fails, the vault emits
  /// ExecutionFailed and the signature is spent, so a failed action can never be replayed later.
  function execute(address to, uint256 value, bytes calldata data, uint256 callGas, uint256 deadline, bytes calldata sig)
    external returns (bytes memory ret)
  {
    if (block.timestamp > deadline) revert Expired();
    if (data.length > MAX_DATA) revert DataTooLarge();   // keeps the gas check below honest (memory cost of copying data)
    uint256 n = nonce;
    if (!_ownerSigned(executeDigest(to, value, data, callGas, n, deadline), sig)) revert BadSignature();
    nonce = n + 1;
    // EIP-150 keeps 1/64 of the remaining gas back, and the CALL itself costs up to ~35k (cold account,
    // value transfer, new account, memory); make sure the call really gets callGas.
    if (gasleft() < callGas + callGas / 63 + 40_000) revert NotEnoughGas();
    bool ok;
    (ok, ret) = to.call{ value: value, gas: callGas }(data);
    if (!ok) {
      // If the call could have run short because the submitter sent too little gas, undo everything instead.
      if (gasleft() <= callGas / 63) revert NotEnoughGas();
      emit ExecutionFailed(n, to, ret);
      return ret;
    }
    emit Executed(n, to, value);
  }

  // ------------------------------------------------------------ owner settings (reached through execute)
  /// Installs a new owner key. Signatures from the old key stop working at once; funds and session stay.
  function rotateKey(bytes calldata newPk) external onlySelf {
    if (newPk.length != 1952 || _zeroT1(newPk)) revert BadKey();
    address ptr = KEYS.storeKey(newPk);
    bytes32 old = keyHash;
    keyPointer = ptr;
    keyHash = keccak256(newPk);
    emit KeyRotated(old, keyHash, ptr);
  }

  /// Gives `agent` the right to send `token` (address(0) = ETH) up to `dailyLimit` per UTC day until `expiry`.
  /// agent = address(0) revokes. One session at a time; a new one replaces the old.
  function setSession(address agent, address token, uint128 dailyLimit, uint64 expiry) external onlySelf {
    session = Session({ agent: agent, expiry: expiry, token: token, day: 0, dailyLimit: dailyLimit, spent: 0 });
    emit SessionSet(agent, token, dailyLimit, expiry);
  }

  // ------------------------------------------------------------ agent
  function spend(address to, uint256 amount) external {
    Session memory s = session;
    if (msg.sender != s.agent || s.agent == address(0)) revert NotSession();
    if (block.timestamp > s.expiry) revert SessionExpired();
    uint32 today = uint32(block.timestamp / 1 days);
    uint256 spent = s.day == today ? s.spent : 0;
    if (spent + amount > s.dailyLimit) revert OverDailyLimit();
    session.day = today;
    session.spent = uint128(spent + amount);
    if (s.token == address(0)) {
      (bool ok, ) = to.call{ value: amount }("");
      if (!ok) revert TransferFailed();
    } else {
      if (s.token.code.length == 0) revert TransferFailed();   // a token address with no code would "succeed" silently
      (bool ok, bytes memory r) = s.token.call(abi.encodeCall(IERC20.transfer, (to, amount)));
      if (!ok || (r.length != 0 && !abi.decode(r, (bool)))) revert TransferFailed();
    }
    emit Spent(msg.sender, to, s.token, amount);
  }

  /// A key whose t1 is all zeros can be forged by anyone (z = y cancels c·t1), so it's refused.
  function _zeroT1(bytes memory pk) internal pure returns (bool zero) {
    zero = true;
    assembly {
      let p := add(pk, 64)                       // skip the length word and the 32-byte rho
      for { let i := 0 } lt(i, 60) { i := add(i, 1) } { if mload(add(p, mul(i, 32))) { zero := 0 break } }   // 1,920 bytes of t1
    }
  }

  function spentToday() external view returns (uint256) {
    return session.day == uint32(block.timestamp / 1 days) ? session.spent : 0;
  }

  // ------------------------------------------------------------ ERC-1271
  /// The owner signs keccak256("\x19\x01" || domain || keccak256(MESSAGE_TYPEHASH, hash)) for this vault.
  function messageDigest(bytes32 hash) public view returns (bytes32) {
    return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), keccak256(abi.encode(MESSAGE_TYPEHASH, hash))));
  }

  function isValidSignature(bytes32 hash, bytes calldata sig) external view returns (bytes4) {
    return _ownerSigned(messageDigest(hash), sig) ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
  }
}
