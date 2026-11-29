"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { useState, useEffect } from "react";
import {
  giwaSepoliaAutoRouteDeployment,
  buildCreateAmmoraV4Launch,
  getAmmoraV4ConfigAtBlock,
  verifyAmmoraV4CoreAtBlock,
  AmmoraDataApiClient,
  AmmoraV4LaunchCurveClient,
} from "@ammora-protocol/sdk";
import { parseEther, erc20Abi } from "viem";

const dataApi = new AmmoraDataApiClient("https://ammora-giwa-sepolia-data.fly.dev");

export default function Home() {
  const { address, isConnected } = useAccount();
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();

  const [tab, setTab] = useState<"create" | "trade">("trade");
  const [configId, setConfigId] = useState("10");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [createStatus, setCreateStatus] = useState("");

  const [launches, setLaunches] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [amount, setAmount] = useState("0.01");
  const [direction, setDirection] = useState<"buy" | "sell">("buy");
  const [quote, setQuote] = useState("");
  const [tradeStatus, setTradeStatus] = useState("");

  useEffect(() => {
    dataApi.getLaunches({ chainId: BigInt(91342) })
      .then((res) => setLaunches(res.items || []))
      .catch(console.error);
  }, []);

  async function handleCreate() {
    if (!publicClient || !walletClient || !address || !name || !symbol) return;
    setCreateStatus("Creating...");

    try {
      const contracts = giwaSepoliaAutoRouteDeployment.contracts.launch;
      const block = await publicClient.getBlockNumber();

      await verifyAmmoraV4CoreAtBlock(publicClient as any, {
        configRegistry: contracts.configRegistry,
        launchFactory: contracts.factory,
        graduationAdapter: contracts.graduationAdapter,
        feePolicy: contracts.feePolicy,
      }, block);

      const entry = await getAmmoraV4ConfigAtBlock(
        publicClient as any,
        contracts.configRegistry,
        BigInt(configId),
        block
      );

      if (!entry.enabled) throw new Error("Config disabled");

      const tx = buildCreateAmmoraV4Launch({
        name,
        symbol,
        metadataURI: "https://example.com/meta.json",
        creatorMetadataURI: "https://example.com/meta.json",
        tokenDecimals: entry.config.tokenDecimals,
      }, BigInt(configId), entry.config.poolCreationFee);

      const hash = await walletClient.sendTransaction({
        to: contracts.factory,
        data: tx.data,
        value: tx.value ?? 0n,
      });

      setCreateStatus(`Done: ${hash.slice(0, 10)}...`);
      setName("");
      setSymbol("");
    } catch (e: any) {
      setCreateStatus("Error: " + (e.shortMessage || e.message));
    }
  }

  async function handleQuote() {
    if (!publicClient || !selected?.curve) return;
    setQuote("...");

    try {
      const contracts = giwaSepoliaAutoRouteDeployment.contracts.launch;
      const block = await publicClient.getBlockNumber();
      const client = new AmmoraV4LaunchCurveClient(publicClient as any, selected.curve, {
        configRegistry: contracts.configRegistry,
        launchFactory: contracts.factory,
        graduationAdapter: contracts.graduationAdapter,
        feePolicy: contracts.feePolicy,
      });

      const amountIn = direction === "buy" ? parseEther(amount) : BigInt(amount);
      const q = await client.quoteExactInputAtBlock(amountIn, direction === "sell", block);

      setQuote(
        direction === "buy"
          ? `${q.amountOut.toString()} tokens`
          : `${(Number(q.amountOut) / 1e18).toFixed(6)} ETH`
      );
    } catch (e: any) {
      setQuote("Error");
    }
  }

  async function handleTrade() {
    if (!publicClient || !walletClient || !address || !selected?.curve) return;
    setTradeStatus("Sending...");

    try {
      const contracts = giwaSepoliaAutoRouteDeployment.contracts.launch;
      const client = new AmmoraV4LaunchCurveClient(publicClient as any, selected.curve, {
        configRegistry: contracts.configRegistry,
        launchFactory: contracts.factory,
        graduationAdapter: contracts.graduationAdapter,
        feePolicy: contracts.feePolicy,
      });

      const amountIn = direction === "buy" ? parseEther(amount) : BigInt(amount);

      if (direction === "sell") {
        const state = await client.getStateAtBlock(await publicClient.getBlockNumber());
        const token = state.baseToken as `0x${string}`;

        const allowance = await publicClient.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "allowance",
          args: [address, selected.curve],
        });

        if (allowance < amountIn) {
          const approveHash = await walletClient.writeContract({
            address: token,
            abi: erc20Abi,
            functionName: "approve",
            args: [selected.curve, amountIn],
          });
          await publicClient.waitForTransactionReceipt({ hash: approveHash });
        }
      }

      const plan = await client.planSwapExactInput({
        includedAmountIn: amountIn,
        baseForQuote: direction === "sell",
        allowPartialFill: false,
        slippageBps: 100,
        recipient: address,
        deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
      });

      const hash = await walletClient.sendTransaction({
        to: plan.transaction.to,
        data: plan.transaction.data,
        value: plan.transaction.value ?? 0n,
      });

      setTradeStatus("Sent");
    } catch (e: any) {
      setTradeStatus("Error");
    }
  }

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "20px" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 30 }}>
        <h1 style={{ margin: 0 }}>Ammora Pad</h1>
        <ConnectButton />
      </header>

      <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
        <button onClick={() => setTab("trade")} style={{ background: tab === "trade" ? "#7c3aed" : "#333" }}>Trade</button>
        <button onClick={() => setTab("create")} style={{ background: tab === "create" ? "#7c3aed" : "#333" }}>Create</button>
      </div>

      {tab === "create" && (
        <div style={{ background: "#111", padding: 30, borderRadius: 16 }}>
          <h2>Create Token</h2>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Name" style={{ marginBottom: 10 }} />
          <input value={symbol} onChange={e => setSymbol(e.target.value)} placeholder="Symbol" style={{ marginBottom: 10 }} />
          <input value={configId} onChange={e => setConfigId(e.target.value)} placeholder="Config ID" style={{ marginBottom: 10 }} />
          <button onClick={handleCreate} disabled={!isConnected}>Create</button>
          <p>{createStatus}</p>
        </div>
      )}

      {tab === "trade" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 340px", gap: 20 }}>
          <div>
            <h2>Launches</h2>
            <div style={{ display: "grid", gap: 10 }}>
              {launches.map((l: any) => (
                <div
                  key={l.curve}
                  onClick={() => setSelected(l)}
                  style={{
                    background: selected?.curve === l.curve ? "#1e1b4b" : "#111",
                    padding: 16,
                    borderRadius: 12,
                    cursor: "pointer",
                    border: selected?.curve === l.curve ? "1px solid #7c3aed" : "1px solid #222"
                  }}
                >
                  <strong>{l.name || "Token"}</strong> <span style={{ color: "#888" }}>{l.symbol}</span>
                  <div style={{ fontSize: 13, color: "#aaa", marginTop: 4 }}>{l.curve}</div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ background: "#111", padding: 20, borderRadius: 16, height: "fit-content" }}>
            {selected ? (
              <>
                <h3>{selected.name || "Token"}</h3>
                <div style={{ display: "flex", gap: 8, margin: "12px 0" }}>
                  <button onClick={() => setDirection("buy")} style={{ flex: 1, background: direction === "buy" ? "#7c3aed" : "#333" }}>Buy</button>
                  <button onClick={() => setDirection("sell")} style={{ flex: 1, background: direction === "sell" ? "#7c3aed" : "#333" }}>Sell</button>
                </div>
                <input value={amount} onChange={e => setAmount(e.target.value)} placeholder={direction === "buy" ? "0.01 ETH" : "amount"} />
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <button onClick={handleQuote} style={{ flex: 1 }}>Quote</button>
                  <button onClick={handleTrade} disabled={!isConnected} style={{ flex: 1 }}>Swap</button>
                </div>
                <p style={{ fontSize: 14 }}>{quote}</p>
                <p style={{ fontSize: 13, color: "#aaa" }}>{tradeStatus}</p>
              </>
            ) : (
              <p style={{ color: "#888" }}>Select a token</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
