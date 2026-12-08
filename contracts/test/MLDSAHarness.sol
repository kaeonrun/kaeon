// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import { MLDSA65 } from "../MLDSA65.sol";

/// Test-only access to the SHAKE and NTT primitives.
contract MLDSAHarness is MLDSA65 {
  function shake(bytes memory input, uint256 rate, uint256 outLen) external pure returns (bytes memory out) {
    Mem memory m = _layout(0);
    out = new bytes(outLen + 32);
    uint256 ip; uint256 op; assembly ("memory-safe") { ip := add(input, 32) op := add(out, 32) }
    _absorb(m.st, rate, ip, input.length);
    _squeeze(m.st, rate, op, outLen);
    assembly ("memory-safe") { mstore(out, outLen) }
  }
  function ntt(uint256[256] memory p) external pure returns (uint256[256] memory) {
    Mem memory m = _layout(0); uint256 ptr; assembly ("memory-safe") { ptr := p } _ntt(ptr, m.zt); return p;
  }

  function sib(bytes memory ct) external pure returns (uint256[256] memory out) {
    Mem memory m = _layout(0); uint256 cp; uint256 op; assembly ("memory-safe") { cp := add(ct, 32) op := out }
    _sampleInBall(m.st, cp, op, m.blk);
  }
  function expA(bytes32 rho, uint256 s_, uint256 r) external pure returns (uint256[256] memory out) {
    Mem memory m = _layout(0); uint256 rp = m.io; uint256 op; assembly ("memory-safe") { mstore(rp, rho) op := out }
    _expandA(m.st, rp, s_, r, op, m.seed, m.blk);
  }
  function hints(bytes memory y) external pure returns (bool ok, uint256[6] memory hb) {
    uint256 yp; uint256 hp; assembly ("memory-safe") { yp := add(y, 32) hp := hb } ok = _hints(yp, hp);
  }
  function decZ(bytes memory sig) external pure returns (bool ok, uint256 z0, uint256 z1279) {
    Mem memory m = _layout(0); uint256 sp; assembly ("memory-safe") { sp := add(sig, 32) } ok = _decodeZ(sp + 48, m.zh);
    uint256 zh = m.zh; assembly ("memory-safe") { z0 := mload(zh) z1279 := mload(add(zh, mul(1279, 32))) }
  }

  function intt(uint256[256] memory p) external pure returns (uint256[256] memory) {
    Mem memory m = _layout(0); uint256 ptr; assembly ("memory-safe") { ptr := p } _invnttNoScale(ptr, m.zt); return p;
  }
  function ver(bytes memory pk, bytes memory msg_, bytes memory sig) external view returns (bool) { return _verify(pk, msg_, sig, address(0), address(0), address(0)); }

  function stage(bytes memory pk, bytes memory msg_, bytes memory sig, uint256 upTo) external view returns (uint256 g) {
    g = gasleft();
    Mem memory m = _layout(msg_.length + 64);
    uint256 pkData; uint256 sigData;
    assembly ("memory-safe") { pkData := add(pk, 32) sigData := add(sig, 32) }
    if (upTo == 0) return g - gasleft();
    _hints(sigData + 3248, m.hb); _decodeZ(sigData + 48, m.zh);
    if (upTo == 1) return g - gasleft();
    for (uint256 i; i < 5; ++i) _ntt(m.zh + i * 8192, m.zt);
    if (upTo == 2) return g - gasleft();
    _sampleInBall(m.st, sigData, m.ch, m.blk); _ntt(m.ch, m.zt);
    if (upTo == 3) return g - gasleft();
    _absorb(m.st, 136, pkData, PK_BYTES); _squeeze(m.st, 136, m.io, 64);
    if (upTo == 4) return g - gasleft();
    m.pk = pkData; _row(m, 0);
    return g - gasleft();
  }
}
