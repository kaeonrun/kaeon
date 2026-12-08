// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { MLDSA65 } from "./MLDSA65.sol";
import { PQKeyStore } from "./PQKeyStore.sol";

/// @notice Shared ML-DSA-65 verifier. Uses the key store's precomputed tables when a key is registered.
contract PQVerifier is MLDSA65 {
  PQKeyStore public immutable KEYS;

  constructor(PQKeyStore keys) { KEYS = keys; }

  function _check(bytes memory pk, bytes calldata message, bytes calldata sig) internal view returns (bool) {
    if (pk.length != PK_BYTES || _zeroT1(pk)) return false;
    bytes32 rho; assembly ("memory-safe") { rho := mload(add(pk, 32)) }
    (address a0, address a1, address t) = KEYS.tables(keccak256(pk), rho);
    return _verify(pk, message, sig, a0, a1, t);
  }

  /// FIPS 204 ML-DSA-65 verification with an empty context string.
  function verify(bytes calldata pk, bytes calldata message, bytes calldata sig) external view returns (bool) {
    return _check(pk, message, sig);
  }

  /// Same, with the key read from a pointer made by PQKeyStore.storeKey.
  function verifyStored(address pkPtr, bytes calldata message, bytes calldata sig) external view returns (bool) {
    bytes memory pk = new bytes(PK_BYTES);
    assembly ("memory-safe") { extcodecopy(pkPtr, add(pk, 32), 1, 1952) }
    return _check(pk, message, sig);
  }

  /// Always takes the slow path (no tables). Useful to compare costs.
  function verifyNoTables(bytes calldata pk, bytes calldata message, bytes calldata sig) external view returns (bool) {
    if (pk.length != PK_BYTES || _zeroT1(pk)) return false;
    return _verify(pk, message, sig, address(0), address(0), address(0));
  }

  /// A key whose t1 is all zeros can be forged by anyone, so it never verifies.
  function _zeroT1(bytes memory pk) internal pure returns (bool zero) {
    zero = true;
    assembly {
      let p := add(pk, 64)
      for { let i := 0 } lt(i, 60) { i := add(i, 1) } { if mload(add(p, mul(i, 32))) { zero := 0 break } }
    }
  }
}
