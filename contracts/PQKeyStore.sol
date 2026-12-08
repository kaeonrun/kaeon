// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { MLDSA65 } from "./MLDSA65.sol";

/// @notice Permissionless ML-DSA-65 key store.
/// Registering a key precomputes ExpandA(rho) and NTT(t1 * 2^13) || tr on-chain and stores them as contract
/// code, so later checks skip most of the hashing. Anyone can register any key: the tables are derived from
/// the public key itself, so registration grants no authority.
contract PQKeyStore is MLDSA65 {
  mapping(bytes32 => address[2]) public aTable; // rho => [rows 0-2, rows 3-5]
  mapping(bytes32 => address) public tTable;    // keccak256(pk) => NTT(t1 * 2^13) || tr

  event KeyStored(address indexed pointer, bytes32 indexed keyHash);
  event RegisteredA(bytes32 indexed rho, uint256 half, address pointer);
  event RegisteredT(bytes32 indexed keyHash, address pointer);

  error BadKey();
  error StoreFailed();
  error BadHalf();

  // ------------------------------------------------------------ storage as code (SSTORE2)
  function _store(bytes memory data) internal returns (address ptr) {
    bytes memory init = abi.encodePacked(hex"61", uint16(data.length + 1), hex"80600a3d393df3", hex"00", data);
    assembly ("memory-safe") { ptr := create(0, add(init, 32), mload(init)) }
    if (ptr == address(0)) revert StoreFailed();
  }

  function _load(address ptr, uint256 len) internal view returns (bytes memory out) {
    out = new bytes(len);
    assembly ("memory-safe") { extcodecopy(ptr, add(out, 32), 1, len) }
  }

  /// Stores a public key as contract code and returns the pointer. Vaults keep only this pointer.
  function storeKey(bytes calldata pk) external returns (address ptr) {
    if (pk.length != PK_BYTES) revert BadKey();
    ptr = _store(pk);
    emit KeyStored(ptr, keccak256(pk));
  }

  function loadKey(address ptr) public view returns (bytes memory) { return _load(ptr, PK_BYTES); }

  // ------------------------------------------------------------ registration
  /// Precomputes rows [3*half, 3*half+3) of ExpandA(rho), packed as uint32 big-endian.
  function registerA(bytes32 rho, uint256 half) external returns (address ptr) {
    if (half > 1) revert BadHalf();
    ptr = aTable[rho][half];
    if (ptr != address(0)) return ptr;
    Mem memory m = _layout(A_HALF_BYTES + 64);
    bytes memory out = new bytes(A_HALF_BYTES);
    uint256 rhoPtr = m.io;
    assembly ("memory-safe") { mstore(rhoPtr, rho) }
    uint256 outData; assembly ("memory-safe") { outData := add(out, 32) }
    for (uint256 rr; rr < 3; ++rr) for (uint256 c; c < 5; ++c) {
      _expandA(m.st, rhoPtr, c, half * 3 + rr, m.ap, m.seed, m.blk);
      uint256 dst = outData + (rr * 5 + c) * 1024; uint256 ap = m.ap;
      assembly ("memory-safe") { for { let j := 0 } lt(j, 256) { j := add(j, 1) } { mstore(add(dst, shl(2, j)), or(shl(224, mload(add(ap, shl(5, j)))), and(mload(add(dst, add(shl(2, j), 4))), 0x00000000ffffffffffffffffffffffffffffffffffffffffffffffffffffffff))) } }
    }
    ptr = _store(out);
    aTable[rho][half] = ptr;
    emit RegisteredA(rho, half, ptr);
  }

  /// Precomputes NTT(t1 * 2^13) for all 6 rows and tr = SHAKE256(pk, 64).
  function registerT(bytes calldata pkIn) external returns (address ptr) {
    if (pkIn.length != PK_BYTES) revert BadKey();
    bytes32 kh = keccak256(pkIn);
    ptr = tTable[kh];
    if (ptr != address(0)) return ptr;
    bytes memory pk = pkIn;
    Mem memory m = _layout(T_BYTES + 64);
    bytes memory out = new bytes(T_BYTES);
    uint256 pkData; uint256 outData; uint256 tp = m.tp;
    assembly ("memory-safe") { pkData := add(pk, 32) outData := add(out, 32) }
    for (uint256 r; r < 6; ++r) {
      _tHatRow(pkData, r, tp, m.zt);
      uint256 dst = outData + r * 1024;
      assembly ("memory-safe") { for { let j := 0 } lt(j, 256) { j := add(j, 1) } { mstore(add(dst, shl(2, j)), or(shl(224, mod(mload(add(tp, shl(5, j))), 8380417)), and(mload(add(dst, add(shl(2, j), 4))), 0x00000000ffffffffffffffffffffffffffffffffffffffffffffffffffffffff))) } }
    }
    _absorb(m.st, 136, pkData, PK_BYTES);
    _squeeze(m.st, 136, outData + 6144, 64);
    ptr = _store(out);
    tTable[kh] = ptr;
    emit RegisteredT(kh, ptr);
  }

  function isRegistered(bytes32 keyHash, bytes32 rho) public view returns (bool) {
    return tTable[keyHash] != address(0) && aTable[rho][0] != address(0) && aTable[rho][1] != address(0);
  }

  /// Precomputed tables for a key: A rows 0-2, A rows 3-5, NTT(t1 * 2^13) || tr. Zero where missing.
  function tables(bytes32 keyHash, bytes32 rho) external view returns (address a0, address a1, address t) {
    a0 = aTable[rho][0]; a1 = aTable[rho][1]; t = tTable[keyHash];
    if (a1 == address(0)) a0 = address(0);
    if (a0 == address(0)) a1 = address(0);
  }
}
