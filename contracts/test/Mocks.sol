// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MockToken {
  mapping(address => uint256) public balanceOf;
  function mint(address to, uint256 a) external { balanceOf[to] += a; }
  function transfer(address to, uint256 a) external returns (bool) { require(balanceOf[msg.sender] >= a, "bal"); balanceOf[msg.sender] -= a; balanceOf[to] += a; return true; }
}

contract Reverter { fallback() external payable { revert("nope"); } }
