// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Monthly plans paid in one ERC-20 (USDG). A vault approves this contract once, then calls
/// subscribe(plan) through a signed execute. Anyone (our keeper) may call renew() in the last two days of a
/// period, which pulls the next payment straight to the treasury. cancel() stops renewal; the paid time stays.
/// A plan with more than one seat lets its subscriber invite other vaults; a vault joins only by accepting.
/// Each subscriber keeps the price and period it agreed to: a later price rise or shorter period never applies
/// to renewals, only to a new subscribe().
contract PQSubscriptions {
  struct Plan { uint128 price; uint32 period; uint16 seats; bool active; }
  struct Sub { uint8 plan; uint64 paidUntil; bool renew; uint128 price; uint32 period; }   // price, period: what this subscriber agreed to

  address public immutable TOKEN;
  address public owner;
  address public pendingOwner;
  address public treasury;
  uint32 public constant RENEW_WINDOW = 2 days;
  uint32 public constant GRACE = 3 days;   // a plan lapsed longer than this needs a new subscribe(), never a silent renew

  mapping(uint8 => Plan) public plans;
  mapping(address => Sub) public subs;
  mapping(address => address) public teamOf;      // member vault => the team's subscriber
  mapping(address => uint16) public memberCount;  // subscriber => members added
  mapping(address => mapping(address => bool)) public invited;   // team => vault => invited (until it joins or the team withdraws)

  event PlanSet(uint8 indexed plan, uint256 price, uint256 period, uint256 seats, bool active);
  event Subscribed(address indexed account, uint8 indexed plan, uint256 paidUntil, uint256 amount);
  event Renewed(address indexed account, uint8 indexed plan, uint256 paidUntil, uint256 amount);
  event RenewalChanged(address indexed account, bool renew);
  event MemberInvited(address indexed team, address indexed member);
  event MemberAdded(address indexed team, address indexed member);
  event MemberRemoved(address indexed team, address indexed member);
  event TreasurySet(address treasury);
  event OwnerSet(address owner);
  event OwnerProposed(address owner);

  error NotOwner();
  error NoSuchPlan();
  error PaymentFailed();
  error NotDue();
  error NoRenewal();
  error TooManyMembers();
  error BadMember();
  error Lapsed();
  error PriceAboveMax();
  error BadAddress();

  constructor(address token, address treasury_) {
    if (token.code.length == 0 || treasury_ == address(0)) revert BadAddress();
    TOKEN = token; owner = msg.sender; treasury = treasury_; emit TreasurySet(treasury_);
  }

  modifier onlyOwner() { if (msg.sender != owner) revert NotOwner(); _; }

  // ---------------------------------------------------------------- subscriber
  /// Starts or extends a plan for msg.sender (the vault). Same plan while active: adds a period at the end.
  /// Another plan while one is active: the new plan starts now and the unused time of the old one is credited
  /// at the old plan's value. maxPrice protects against a price change landing before this call.
  function subscribe(uint8 planId, uint128 maxPrice) external {
    Plan memory p = plans[planId];
    if (!p.active || p.price == 0) revert NoSuchPlan();
    if (p.price > maxPrice) revert PriceAboveMax();
    if (memberCount[msg.sender] + 1 > p.seats) revert TooManyMembers(); // a Team with members can't drop to a one-seat plan
    Sub memory s = subs[msg.sender];
    uint64 now_ = uint64(block.timestamp);
    uint64 until;
    if (s.plan == planId && s.paidUntil > now_) until = s.paidUntil + p.period;
    else {
      uint256 credit = 0;
      if (s.plan != 0 && s.paidUntil > now_ && s.period != 0)   // unused old time, valued at what was paid for it, in new-plan seconds
        credit = uint256(s.paidUntil - now_) * s.price * p.period / (uint256(s.period) * p.price);
      if (credit > 3650 days) credit = 3650 days;
      until = now_ + p.period + uint64(credit);
    }
    subs[msg.sender] = Sub({ plan: planId, paidUntil: until, renew: true, price: p.price, period: p.period });
    _charge(msg.sender, p.price);   // state first, payment last
    emit Subscribed(msg.sender, planId, until, p.price);
  }

  /// Pulls the next payment for `account` once it is within RENEW_WINDOW of its end (or already lapsed).
  function renew(address account) external {
    Sub memory s = subs[account];
    if (!s.renew || s.plan == 0) revert NoRenewal();
    if (block.timestamp + RENEW_WINDOW < s.paidUntil) revert NotDue();
    if (block.timestamp > s.paidUntil + GRACE) revert Lapsed();
    Plan memory p = plans[s.plan];
    if (!p.active) revert NoSuchPlan();
    uint128 price = p.price < s.price ? p.price : s.price;   // a price rise only applies after the subscriber subscribes again
    uint32 period = p.period > s.period ? p.period : s.period; // a shorter period never applies to an existing subscriber
    if (price == 0) revert NoSuchPlan();
    uint64 start = s.paidUntil > block.timestamp ? s.paidUntil : uint64(block.timestamp);
    Sub storage w = subs[account];
    w.paidUntil = start + period; w.price = price; w.period = period;   // what this period was actually bought at
    _charge(account, price);
    emit Renewed(account, s.plan, start + period, price);
  }

  function cancel() external { subs[msg.sender].renew = false; emit RenewalChanged(msg.sender, false); }
  function resume() external { if (subs[msg.sender].plan == 0) revert NoSuchPlan(); subs[msg.sender].renew = true; emit RenewalChanged(msg.sender, true); }

  /// The team's subscriber invites a vault. Nothing changes for that vault until it calls join().
  function addMember(address member) external {
    (uint8 planId, , ) = _own(msg.sender);
    if (planId == 0 || memberCount[msg.sender] + 1 >= plans[planId].seats) revert TooManyMembers();
    if (member == address(0) || member == msg.sender || teamOf[msg.sender] != address(0)) revert BadMember();
    invited[msg.sender][member] = true;
    emit MemberInvited(msg.sender, member);
  }
  function withdrawInvite(address member) external { delete invited[msg.sender][member]; }
  /// A vault accepts an invite. It must not be in another team or run a team of its own.
  function join(address team) external {
    if (team == address(0) || !invited[team][msg.sender]) revert BadMember();
    if (teamOf[msg.sender] != address(0) || memberCount[msg.sender] != 0 || teamOf[team] != address(0)) revert BadMember();
    (uint8 planId, , ) = _own(team);
    if (planId == 0 || memberCount[team] + 1 >= plans[planId].seats) revert TooManyMembers();
    delete invited[team][msg.sender];
    teamOf[msg.sender] = team; memberCount[team]++;
    emit MemberAdded(team, msg.sender);
  }
  /// The team's subscriber removes a member, or a member leaves.
  function removeMember(address member) external {
    address team = teamOf[member];
    if (team == address(0) || (msg.sender != team && msg.sender != member)) revert BadMember();
    delete teamOf[member]; memberCount[team]--;
    emit MemberRemoved(team, member);
  }

  // ---------------------------------------------------------------- views
  function _own(address a) internal view returns (uint8, address, uint64) {
    Sub memory s = subs[a];
    return s.paidUntil > block.timestamp ? (s.plan, a, s.paidUntil) : (uint8(0), address(0), uint64(0));
  }
  /// The plan `account` gets today: its own, or its team's. payer is the account whose quota it uses.
  function planOf(address account) external view returns (uint8 plan, address payer, uint64 paidUntil) {
    (plan, payer, paidUntil) = _own(account);
    if (plan != 0) return (plan, payer, paidUntil);
    address team = teamOf[account];
    if (team != address(0)) return _own(team);
  }

  // ---------------------------------------------------------------- admin
  function setPlan(uint8 id, uint128 price, uint32 period, uint16 seats, bool active) external onlyOwner {
    if (id == 0 || seats == 0 || price == 0 || period <= RENEW_WINDOW) revert NoSuchPlan();
    plans[id] = Plan(price, period, seats, active); emit PlanSet(id, price, period, seats, active);
  }
  function setTreasury(address t) external onlyOwner { if (t == address(0)) revert BadAddress(); treasury = t; emit TreasurySet(t); }
  /// Two steps: the new owner must accept, so a typo can't hand the contract to nobody.
  function setOwner(address o) external onlyOwner { if (o == address(0)) revert BadAddress(); pendingOwner = o; emit OwnerProposed(o); }
  function acceptOwner() external { if (msg.sender != pendingOwner) revert NotOwner(); owner = msg.sender; pendingOwner = address(0); emit OwnerSet(msg.sender); }

  function _charge(address from, uint256 amount) internal {
    (bool ok, bytes memory r) = TOKEN.call(abi.encodeWithSignature("transferFrom(address,address,uint256)", from, treasury, amount));
    if (!ok || (r.length != 0 && !abi.decode(r, (bool)))) revert PaymentFailed();
  }
}
