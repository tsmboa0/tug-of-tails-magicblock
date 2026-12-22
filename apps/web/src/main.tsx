import { Buffer } from "buffer";
(globalThis as unknown as { Buffer: typeof Buffer }).Buffer ??= Buffer;

import { createRoot } from "react-dom/client";
import "./styles/app.css";
import { App } from "./App";
import { layout } from "./lib/layout";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";

import { Component, type ReactNode } from "react";

class Boundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", background: "#2a1a10" }}>
        <div className="panel" style={{ padding: 24, textAlign: "center", maxWidth: 420 }}>
          <h2 style={{ fontFamily: "var(--display)", fontWeight: 400, margin: 0 }}>A gecko tripped on the rope</h2>
          <p style={{ color: "#6b5443" }}>Something went wrong. Reload to jump back in.</p>
          <button className="btn" onClick={() => location.reload()}>Reload</button>
        </div>
      </div>
    );
  }
}

const DEVNET = "https://api.devnet.solana.com";

// wallet problems surface as a toast in the game
const walletError = (e: Error) => {
  const cancelled = /reject|denied|cancel/i.test(`${e.name} ${e.message}`);
  const text = cancelled ? "Wallet request cancelled." : e.message ? `Wallet: ${e.message}` : "The wallet didn't respond. Try again.";
  window.dispatchEvent(new CustomEvent("tot:toast", { detail: text }));
};

layout.init();

createRoot(document.getElementById("root")!).render(
  <Boundary>
    <ConnectionProvider endpoint={DEVNET}>
      <WalletProvider wallets={[]} autoConnect onError={walletError}>
        <App />
      </WalletProvider>
    </ConnectionProvider>
  </Boundary>,
);
