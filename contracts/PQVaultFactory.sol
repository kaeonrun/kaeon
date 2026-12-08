// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { PQVault } from "./PQVault.sol";
import { PQVerifier } from "./PQVerifier.sol";
import { PQKeyStore } from "./PQKeyStore.sol";

/// @notice Deploys vaults that share one verifier and key store.
contract PQVaultFactory {
  PQVerifier public immutable VERIFIER;
  PQKeyStore public immutable KEYS;

  /// Vaults made here. Services (the relayer, alerts) only act for these.
  mapping(address => bool) public isVault;

  event VaultCreated(address indexed vault, bytes32 indexed keyHash, address indexed creator);

  constructor(PQVerifier verifier) { VERIFIER = verifier; KEYS = verifier.KEYS(); }

  function create(bytes calldata pk, bytes32 salt) external returns (PQVault vault) {
    address ptr = KEYS.storeKey(pk);
    vault = new PQVault{ salt: keccak256(abi.encode(keccak256(pk), salt)) }(VERIFIER, ptr);
    isVault[address(vault)] = true;
    emit VaultCreated(address(vault), keccak256(pk), msg.sender);
  }
}
