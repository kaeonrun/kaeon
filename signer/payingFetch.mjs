// payingFetch: a fetch for agents that answers HTTP 402 (x402 "exact" scheme, EIP-3009) by paying in USDG.
// When the agent's own balance is short it draws only the difference from the vault through its session;
// the vault enforces the daily limit on-chain. maxPerPayment and payTo are checked before anything moves.
import { Contract, getAddress, hexlify, randomBytes } from "ethers";

const TYPES = { TransferWithAuthorization: [
  { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
  { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] };
const ERC20 = ["function balanceOf(address) view returns (uint256)"];
const VAULT = ["function spend(address to, uint256 amount)"];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64");
const unb64 = (s) => JSON.parse(Buffer.from(s, "base64").toString("utf8"));

export class PaymentRefused extends Error { constructor(code, message) { super(message); this.code = code; } }

/**
 * @param {object} o
 * @param {import("ethers").Wallet} o.wallet  the agent's own key (connected to a provider)
 * @param {string} o.vault                    vault address with a session for this agent
 * @param {string} o.asset                    USDG address
 * @param {string} o.network                  e.g. "eip155:46630"
 * @param {bigint} o.maxPerPayment            largest single payment, in base units
 * @param {bigint} [o.maxTotal]              most this fetch may pay in total (default 20x maxPerPayment); a server that
 *                                           answers 402 on every call can't run the allowance down past it
 * @param {string[]} [o.payTo]                allow-list of receivers (strongly recommended; without it any 402 server can be paid)
 */
export function payingFetch({ wallet, vault, asset, network, maxPerPayment, payTo, maxTotal, fetchImpl = fetch }) {
  const budget = BigInt(maxTotal ?? BigInt(maxPerPayment) * 20n); let paid = 0n, warned = false;
  const allow = payTo?.map((a) => getAddress(a));
  const token = new Contract(asset, ERC20, wallet), v = new Contract(vault, VAULT, wallet);
  return async function pay(url, init = {}) {
    let res = await fetchImpl(url, init);
    if (res.status !== 402) return res;
    const h = res.headers.get("payment-required");
    const pr = h ? unb64(h) : await res.json();
    const req = pr?.accepts?.find((a) => a.scheme === "exact" && a.network === network && getAddress(a.asset) === getAddress(asset));
    if (!req) throw new PaymentRefused("no_terms", `No payment offer in USDG on ${network}.`);
    let amount; try { amount = BigInt(req.maxAmountRequired ?? req.amount); } catch { throw new PaymentRefused("bad_terms", "The payment amount isn't a number."); }
    if (amount <= 0n) throw new PaymentRefused("bad_terms", "The payment amount must be above zero.");
    if (amount > BigInt(maxPerPayment)) throw new PaymentRefused("over_max", `Asked for ${amount}, over maxPerPayment ${maxPerPayment}.`);
    if (allow && !allow.includes(getAddress(req.payTo))) throw new PaymentRefused("receiver", `Receiver ${req.payTo} is not in payTo.`);
    if (!allow && !warned) { warned = true; console.warn("payingFetch: no payTo list, so any server that answers 402 can be paid (up to maxPerPayment, maxTotal in all). Pass payTo to limit receivers."); }
    if (paid + amount > budget) throw new PaymentRefused("over_total", `Paying ${amount} would pass this fetch's total budget of ${budget}.`);
    paid += amount;   // counted before any money moves, so a failure below can't be retried past the budget

    const have = await token.balanceOf(wallet.address);
    if (have < amount) await (await v.spend(wallet.address, amount - have)).wait(); // reverts past the daily limit

    const blk = await wallet.provider?.getBlock("latest").catch(() => null);   // the token checks chain time, not ours
    const now = Math.max(Math.floor(Date.now() / 1000), Number(blk?.timestamp || 0)), chainId = Number(network.split(":")[1]);
    const auth = { from: wallet.address, to: getAddress(req.payTo), value: amount, validAfter: BigInt(now - 10),
      validBefore: BigInt(now + Math.min(req.maxTimeoutSeconds || 120, 600)), nonce: hexlify(randomBytes(32)) };
    const signature = await wallet.signTypedData({ name: req.extra?.name, version: req.extra?.version, chainId, verifyingContract: getAddress(req.asset) }, TYPES, auth);
    const authorization = { ...auth, value: String(auth.value), validAfter: String(auth.validAfter), validBefore: String(auth.validBefore) };
    const header = b64({ x402Version: 1, scheme: "exact", network, payload: { signature, authorization } });
    res = await fetchImpl(url, { ...init, headers: { ...(init.headers || {}), "X-PAYMENT": header } });
    return res;
  };
}
