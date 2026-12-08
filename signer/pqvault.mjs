// Client helpers: make an ML-DSA-65 key from a 32-byte seed, and sign vault actions.
// The digest is computed here from the action itself, never taken from an RPC node.
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { TypedDataEncoder, getBytes, hexlify } from "ethers";

export const keyFromSeed = (seed) => { const { publicKey, secretKey } = ml_dsa65.keygen(getBytes(seed)); return { publicKey, secretKey }; };

export const domain = (chainId, vault) => ({ name: "Kaeon", version: "1", chainId, verifyingContract: vault });
export const EXECUTE_TYPES = { Execute: [
  { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" },
  { name: "callGas", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };
export const MESSAGE_TYPES = { Message: [{ name: "hash", type: "bytes32" }] };

export function executeDigest({ chainId, vault, to, value, data, callGas, nonce, deadline }) {
  return TypedDataEncoder.hash(domain(chainId, vault), EXECUTE_TYPES, { to, value, data, callGas, nonce, deadline });
}
export function messageDigest({ chainId, vault, hash }) { return TypedDataEncoder.hash(domain(chainId, vault), MESSAGE_TYPES, { hash }); }

/** Signs the 32-byte digest as the ML-DSA-65 message (pure ML-DSA, empty context). */
export function signDigest(digest, secretKey) { return hexlify(ml_dsa65.sign(getBytes(digest), secretKey)); }
export function signExecute(action, secretKey) { return signDigest(executeDigest(action), secretKey); }
