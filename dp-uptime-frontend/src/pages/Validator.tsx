// src/pages/Validator.tsx — Clean version using global MonitoringContext
import React, { useState } from "react";
import { Globe, Network, TrendingUp, Zap, Activity, DollarSign, Eye, EyeOff, Wifi, WifiOff, Power, PowerOff, Moon, Sun } from "lucide-react";
import { SignedIn, SignedOut, SignInButton, SignUpButton, UserButton, useUser } from "@clerk/clerk-react";
import toast, { Toaster } from "react-hot-toast";
import { XAxis, YAxis, Tooltip, ResponsiveContainer, Area, AreaChart } from "recharts";
import { useMonitoring } from "../context/MonitoringContext";
import { usePhantom } from "../context/PhantomWalletContext";
import { useTheme } from "../hooks/ThemeContext";

// ---------- Navbar ----------
function Navbar({ nodesOnline = 0 }: { nodesOnline?: number }): React.ReactElement {
  const { isDark, toggleTheme } = useTheme();
  const { isSignedIn } = useUser();
  const phantom = (() => { try { return usePhantom(); } catch { return { address: null, connect: async () => {}, disconnect: async () => {}, isInstalled: false, isConnecting: false } as any; } })();

  const handleConnect = async () => {
    if (!isSignedIn) { toast.error("Please sign in first."); return; }
    try { await phantom.connect(); toast.success("Wallet connected"); } catch { toast.error("Wallet connect failed"); }
  };

  const handleDisconnect = async () => {
    try { await phantom.disconnect(); toast.success("Wallet disconnected"); } catch { toast.error("Disconnect failed"); }
  };

  return (
    <nav className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${isDark 
      ? 'bg-slate-950/80 border-slate-800/50' : 'bg-white/80 border-slate-200/50'
    } backdrop-blur-xl border-b`}>
      <div className="max-w-7xl mx-auto px-6">
        <div className="flex items-center justify-between h-16">
          <div className="flex items-center space-x-3 cursor-pointer" onClick={() => window.location.assign("/")} role="button" aria-label="Home">
            <div className="relative">
              <Network className={`w-7 h-7 ${isDark ? "text-blue-400" : "text-blue-600"}`} />
              <div className="absolute -top-1 -right-1 w-2 h-2 bg-green-500 rounded-full" />
            </div>
            <span className={`text-lg font-semibold ${isDark ? 'text-white' : 'text-slate-900'}`}>Owlwatch</span>
          </div>

          <div className="flex items-center space-x-6">
            <div className={`hidden md:flex items-center space-x-2 px-3 py-1.5 rounded-full text-sm ${isDark 
              ? 'bg-slate-800/50 text-slate-300' : 'bg-slate-100/80 text-slate-700'}`}>
              <div className="w-2 h-2 bg-green-500 rounded-full" />
              <span>{nodesOnline} Nodes Online</span>
            </div>

            <button onClick={toggleTheme} aria-label="Toggle theme" className={`p-2 rounded-lg transition-colors ${isDark 
              ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'}`}>
              {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            {phantom.address ? (
              <button onClick={handleDisconnect} className="px-4 py-2 rounded-lg text-sm font-medium bg-red-600 text-white hover:bg-red-700">
                <div className="flex items-center gap-2"><PowerOff className="w-4 h-4" />Disconnect</div>
              </button>
            ) : (
              <button onClick={handleConnect} className="px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700">
                <div className="flex items-center gap-2"><Power className="w-4 h-4" />Connect</div>
              </button>
            )}

            <SignedOut>
              <SignInButton><button className={`px-4 py-2 rounded-lg text-sm font-medium ${isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-700 hover:bg-slate-100'}`}>Sign In</button></SignInButton>
              <SignUpButton><button className="px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700">Sign Up</button></SignUpButton>
            </SignedOut>
            <SignedIn><UserButton afterSignOutUrl="/" /></SignedIn>
          </div>
        </div>
      </div>
    </nav>
  );
}

// ---------- Main Page ----------
export default function Validator(): React.ReactElement {
  const { isDark } = useTheme();
  const phantom = (() => { try { return usePhantom(); } catch { return { address: null, connect: async () => {}, disconnect: async () => {}, isInstalled: false, isConnecting: false } as any; } })();
  const publicKey = phantom?.address ?? "";
  
  const monitoring = (() => { try { return useMonitoring(); } catch { return null; } })();
  const isMonitoring = monitoring?.isMonitoring ?? false;
  const livePoints = monitoring?.livePoints ?? [];
  const pendingPayoutsSol = monitoring?.pendingPayoutsSol ?? null;
  const validatorsCount = monitoring?.validatorsCount ?? 0;
  const startMonitoring = monitoring?.startMonitoring ?? (() => {});
  const stopMonitoring = monitoring?.stopMonitoring ?? (() => {});
  const withdraw = monitoring?.withdraw ?? (async () => false);

  const [showKey, setShowKey] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawLoading, setWithdrawLoading] = useState(false);

  const handleStart = async () => {
    if (!publicKey) { toast.error("Connect your wallet first."); return; }
    toast.loading("Starting monitoring...", { id: "start-mon" });
    await startMonitoring();
    toast.dismiss("start-mon");
    toast.success("Monitoring started");
  };

  const handleStop = () => {
    stopMonitoring();
    toast.success("Monitoring stopped");
  };

  const handleWithdraw = async () => {
    if (!pendingPayoutsSol || pendingPayoutsSol <= 0) { toast.error("No payouts available"); return; }
    setWithdrawLoading(true);
    const success = await withdraw();
    if (success) toast.success("Withdrawal successful");
    else toast.error("Withdrawal failed");
    setWithdrawLoading(false);
    setWithdrawOpen(false);
  };

  const totalFromPoints = livePoints.reduce((s, p) => s + (p.value || 0), 0);
  const formatMoney = (n: number) => isNaN(n) ? "-" : `${n.toLocaleString(undefined, { maximumFractionDigits: 6 })} SOL`;

  return (
    <>
      <Navbar nodesOnline={validatorsCount ?? 0} />

      <div className={`min-h-screen transition-colors duration-300 pt-16 ${isDark ? 'bg-slate-950' : 'bg-gray-50'}`}>
        <div className="fixed inset-0 pointer-events-none" style={{
          backgroundImage: isDark 
            ? 'radial-gradient(rgba(59, 130, 246, 0.4) 1px, transparent 1px)'
            : 'radial-gradient(rgba(100, 116, 139, 0.2) 1px, transparent 1px)',
          backgroundSize: '50px 50px'
        }} />

        <Toaster position="top-right" toastOptions={{ style: {
          background: isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.9)',
          color: isDark ? '#e2e8f0' : '#1e293b',
          border: isDark ? '1px solid rgba(71, 85, 105, 0.3)' : '1px solid rgba(226, 232, 240, 0.3)',
          backdropFilter: 'blur(10px)', borderRadius: '8px'
        }}} />

        <div className="max-w-6xl mx-auto py-8 px-6">
          <div className={`rounded-lg shadow-xl transition-colors duration-300 ${isDark 
            ? 'bg-slate-900/90 border border-slate-800' : 'bg-white/90 border border-slate-200'} backdrop-blur-sm`}>
            <div className="p-8">
              {/* Header */}
              <div className="flex items-start justify-between mb-8">
                <div className="flex items-center gap-4">
                  <div className={`p-3 rounded-lg ${isDark ? 'bg-blue-500/10' : 'bg-blue-50'}`}>
                    <Globe className={`w-8 h-8 ${isDark ? 'text-blue-400' : 'text-blue-600'}`} />
                  </div>
                  <div>
                    <h1 className={`text-3xl font-bold mb-1 ${isDark ? 'text-white' : 'text-slate-900'}`}>Validator Control Center</h1>
                    <p className={`text-lg ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>Real-time Network Monitoring & Earnings</p>
                  </div>
                </div>
                <div className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium ${
                  isMonitoring 
                    ? isDark ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 'bg-green-50 text-green-700 border border-green-200'
                    : isDark ? 'bg-slate-800 text-slate-400 border border-slate-700' : 'bg-gray-100 text-gray-600 border border-gray-300'
                }`}>
                  {isMonitoring ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
                  {isMonitoring ? 'LIVE' : 'OFFLINE'}
                </div>
              </div>

              {/* Public key + controls */}
              <div className="mb-8">
                <label className={`block text-sm font-medium mb-3 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>Validator Public Key</label>
                <div className="flex gap-3">
                  <div className="flex-1 relative">
                    <input
                      value={showKey ? publicKey : publicKey ? '•'.repeat(Math.min(publicKey.length, 40)) : ''}
                      readOnly
                      placeholder="Connect your wallet to start"
                      className={`w-full px-4 py-3 rounded-lg text-sm font-mono transition-colors ${isDark 
                        ? 'bg-slate-800 border border-slate-700 text-slate-200 placeholder-slate-500'
                        : 'bg-white border border-slate-300 text-slate-900 placeholder-slate-400'} focus:outline-none`}
                    />
                    {publicKey && (
                      <button type="button" onClick={() => setShowKey(!showKey)}
                        className={`absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded ${isDark ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-700'}`}>
                        {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    )}
                  </div>
                  {isMonitoring ? (
                    <button onClick={handleStop} className="px-6 py-3 rounded-lg font-medium text-white bg-red-600 hover:bg-red-700">
                      <div className="flex items-center gap-2"><PowerOff className="w-4 h-4" />Stop</div>
                    </button>
                  ) : (
                    <button onClick={handleStart} className="px-6 py-3 rounded-lg font-medium text-white bg-blue-600 hover:bg-blue-700">
                      <div className="flex items-center gap-2"><Zap className="w-4 h-4" />Start</div>
                    </button>
                  )}
                </div>
              </div>

              {/* Stats */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                <div className={`p-6 rounded-lg ${isDark ? 'bg-slate-800/50 border border-slate-700' : 'bg-slate-50 border border-slate-200'}`}>
                  <div className="flex items-start justify-between mb-4">
                    <div className={`p-2 rounded ${isDark ? 'bg-blue-500/10' : 'bg-blue-50'}`}>
                      <TrendingUp className={`w-5 h-5 ${isDark ? 'text-blue-400' : 'text-blue-600'}`} />
                    </div>
                    <span className={`text-xs font-medium px-2 py-1 rounded ${isDark ? 'bg-slate-700 text-slate-300' : 'bg-white text-slate-600'}`}>Total Earned</span>
                  </div>
                  <div className={`text-2xl font-bold mb-1 ${isDark ? 'text-white' : 'text-slate-900'}`}>{formatMoney(totalFromPoints)}</div>
                  <div className={`text-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Session earnings</div>
                </div>

                <div className={`p-6 rounded-lg ${isDark ? 'bg-slate-800/50 border border-slate-700' : 'bg-slate-50 border border-slate-200'}`}>
                  <div className="flex items-start justify-between mb-4">
                    <div className={`p-2 rounded ${isDark ? 'bg-green-500/10' : 'bg-green-50'}`}>
                      <DollarSign className={`w-5 h-5 ${isDark ? 'text-green-400' : 'text-green-600'}`} />
                    </div>
                    <span className={`text-xs font-medium px-2 py-1 rounded ${isDark ? 'bg-slate-700 text-slate-300' : 'bg-white text-slate-600'}`}>Available</span>
                  </div>
                  <div className={`text-2xl font-bold mb-3 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                    {pendingPayoutsSol === null ? "-" : formatMoney(pendingPayoutsSol)}
                  </div>
                  <button onClick={() => setWithdrawOpen(true)} className="w-full px-4 py-2 rounded-lg font-medium text-white bg-green-600 hover:bg-green-700">Withdraw</button>
                </div>
              </div>

              {/* Chart */}
              <div>
                <div className="flex items-center justify-between mb-6">
                  <h3 className={`text-xl font-semibold ${isDark ? 'text-white' : 'text-slate-900'}`}>Live Earnings Stream</h3>
                  <div className={`flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium ${isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'}`}>
                    <Activity className="w-3 h-3" />Real-time
                  </div>
                </div>
                <div className={`rounded-lg p-6 ${isDark ? 'bg-slate-800/30 border border-slate-700' : 'bg-white border border-slate-200'}`}>
                  <ResponsiveContainer width="100%" height={400}>
                    <AreaChart data={livePoints} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
                      <defs>
                        <linearGradient id="earningsGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={isDark ? "#3b82f6" : "#2563eb"} stopOpacity={0.3}/>
                          <stop offset="100%" stopColor={isDark ? "#3b82f6" : "#2563eb"} stopOpacity={0.05}/>
                        </linearGradient>
                      </defs>
                      <XAxis dataKey="time" tickFormatter={(t) => String(t).slice(11, 19)} minTickGap={30}
                        tick={{ fontSize: 12, fill: isDark ? '#94a3b8' : '#64748b' }}
                        axisLine={{ stroke: isDark ? '#475569' : '#cbd5e1' }} />
                      <YAxis tick={{ fontSize: 12, fill: isDark ? '#94a3b8' : '#64748b' }}
                        axisLine={{ stroke: isDark ? '#475569' : '#cbd5e1' }} />
                      <Tooltip formatter={(value: any) => [`${Number(value).toFixed(6)} SOL`, 'Earnings']}
                        contentStyle={{ backgroundColor: isDark ? 'rgba(15,23,42,0.95)' : 'rgba(255,255,255,0.95)',
                          border: isDark ? '1px solid rgba(71,85,105,0.3)' : '1px solid rgba(226,232,240,0.3)',
                          borderRadius: '8px', color: isDark ? '#e2e8f0' : '#1e293b', fontSize: '13px' }} />
                      <Area type="monotone" dataKey="value" stroke={isDark ? "#3b82f6" : "#2563eb"} strokeWidth={2}
                        fill="url(#earningsGradient)" dot={{ fill: isDark ? "#3b82f6" : "#2563eb", strokeWidth: 2, r: 3 }}
                        activeDot={{ r: 5, stroke: isDark ? "#3b82f6" : "#2563eb", strokeWidth: 2, fill: isDark ? "#0f172a" : "#ffffff" }} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Withdraw Modal */}
        {withdrawOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className={`rounded-lg max-w-md w-full p-6 ${isDark ? 'bg-slate-900 text-white border border-slate-700' : 'bg-white text-gray-900 border border-slate-200'} shadow-xl`}>
              <div className="text-center mb-6">
                <div className={`w-12 h-12 rounded-lg mx-auto mb-4 flex items-center justify-center ${isDark ? 'bg-green-500/10' : 'bg-green-50'}`}>
                  <DollarSign className={`w-6 h-6 ${isDark ? 'text-green-400' : 'text-green-600'}`} />
                </div>
                <h3 className="text-xl font-semibold mb-2">Withdraw Earnings</h3>
              </div>
              <div className={`p-4 rounded-lg mb-6 text-center ${isDark ? 'bg-slate-800' : 'bg-slate-50'}`}>
                <p className="text-sm mb-2">Available Balance</p>
                <div className="text-2xl font-bold">{formatMoney(Number(pendingPayoutsSol ?? 0))}</div>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setWithdrawOpen(false)}
                  className={`flex-1 px-4 py-2 rounded-lg font-medium ${isDark ? 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 border border-gray-200'}`}>
                  Cancel
                </button>
                <button onClick={handleWithdraw} disabled={withdrawLoading || (pendingPayoutsSol ?? 0) <= 0}
                  className="flex-1 px-4 py-2 rounded-lg font-medium text-white bg-green-600 hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed">
                  {withdrawLoading ? "Processing..." : "Withdraw"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
