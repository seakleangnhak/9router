"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import PropTypes from "prop-types";
import { Card, Button, Input, Modal, CardSkeleton, Toggle, ConfirmModal } from "@/shared/components";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import {
  TUNNEL_BENEFITS,
  TUNNEL_PING_INTERVAL_MS,
  TUNNEL_PING_MAX_MS,
  STATUS_POLL_FAST_MS,
  REACHABLE_MISS_THRESHOLD,
  CLIENT_PING_FAST_MS,
} from "./endpointConstants";
import { clientPingUrl, clientPingAny } from "./endpointPing";
import useSettingsStore from "@/store/settingsStore";
import EndpointRow from "./components/EndpointRow";
import StatusAlert from "./components/StatusAlert";
import Tooltip from "./components/Tooltip";
import SecurityWarning from "./components/SecurityWarning";
import { FAST_MODES } from "@/lib/db/helpers/apiKeyFastMode.js";
import KeyAccessControls from "./components/KeyAccessControls";
import KeyLimitFields, { limitFormFromKey, limitFormError, limitPayloadFromForm } from "./components/KeyLimitFields";
import { KeyLimitBadge, KeyLimitMeter } from "./components/KeyLimitStatus";
import { API_KEY_NAME_MAX_LENGTH, API_KEY_NOTE_MAX_LENGTH } from "@/shared/constants/apiKeys.js";
export default function APIPageClient({ machineId }) {
  const [keys, setKeys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyLimits, setNewKeyLimits] = useState(() => limitFormFromKey(null));
  const [editKey, setEditKey] = useState(null);
  const [editName, setEditName] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editError, setEditError] = useState("");
  const [editLimits, setEditLimits] = useState(() => limitFormFromKey(null));
  const [newKeyProxyPoolId, setNewKeyProxyPoolId] = useState(null);
  const [creatingKey, setCreatingKey] = useState(false);
  const [createKeyError, setCreateKeyError] = useState("");
  const [createdKey, setCreatedKey] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [fastModeSaving, setFastModeSaving] = useState(null);
  const [fastModeError, setFastModeError] = useState("");
  const [proxyPools, setProxyPools] = useState([]);
  const [proxyPoolsLoading, setProxyPoolsLoading] = useState(true);
  const [proxyPoolsError, setProxyPoolsError] = useState("");
  const [proxySaving, setProxySaving] = useState(null);
  const [proxyErrors, setProxyErrors] = useState({});
  const [showBulkProxyModal, setShowBulkProxyModal] = useState(false);
  const [bulkProxyError, setBulkProxyError] = useState("");
  const bulkProxyDialogRef = useRef(null);

  useEffect(() => {
    if (!showBulkProxyModal) return;
    const trigger = document.activeElement;
    bulkProxyDialogRef.current?.focus();
    return () => trigger?.focus();
  }, [showBulkProxyModal]);

  const [requireApiKey, setRequireApiKey] = useState(false);
  const [requireLogin, setRequireLogin] = useState(true);
  const [hasPassword, setHasPassword] = useState(true);
 const [tunnelDashboardAccess, setTunnelDashboardAccess] = useState(false);

 // Cloudflare Tunnel state
  const [tunnelChecking, setTunnelChecking] = useState(true);
  const [tunnelEnabled, setTunnelEnabled] = useState(false);
  const [tunnelReachable, setTunnelReachable] = useState(false);
  const [tunnelUrl, setTunnelUrl] = useState("");
  const [tunnelPublicUrl, setTunnelPublicUrl] = useState("");
  const [tunnelLoading, setTunnelLoading] = useState(false);
  const [tunnelProgress, setTunnelProgress] = useState("");
  const [tunnelStatus, setTunnelStatus] = useState(null);
  const [showEnableTunnelModal, setShowEnableTunnelModal] = useState(false);
  const [showDisableTunnelModal, setShowDisableTunnelModal] = useState(false);

  // Tailscale state
  const [tsEnabled, setTsEnabled] = useState(false);
  const [tsReachable, setTsReachable] = useState(false);
  const [tsUrl, setTsUrl] = useState("");
  const [tsLoading, setTsLoading] = useState(false);
  const [tsProgress, setTsProgress] = useState("");
  const [tsStatus, setTsStatus] = useState(null);
  const [tsAuthUrl, setTsAuthUrl] = useState("");
  const [tsAuthLabel, setTsAuthLabel] = useState("");
  const [tsInstalled, setTsInstalled] = useState(null); // null=checking, true/false
  const [tsInstalling, setTsInstalling] = useState(false);
  const [tsInstallLog, setTsInstallLog] = useState([]);
  const [tsSudoPassword, setTsSudoPassword] = useState("");
  const [tsConnecting, setTsConnecting] = useState(false);
  const [showTsModal, setShowTsModal] = useState(false);
  const [showDisableTsModal, setShowDisableTsModal] = useState(false);
  const tsLogRef = useRef(null);

  // Debounce reachable=false: server may briefly return false during background refresh.
  // Only flip UI to "reconnecting" after N consecutive misses to avoid spinner flicker.
  const tunnelMissRef = useRef(0);
  const tsMissRef = useRef(0);
  // Browser-side reachable cache (independent of backend DNS quirks)
  const tunnelClientReachableRef = useRef(false);
  const tsClientReachableRef = useRef(false);
  // Track whether reachable=true was ever observed in this session.
  // Distinguishes "Checking..." (initial cold cache) from "Reconnecting..." (lost connection).
  const tunnelEverReachableRef = useRef(false);
  const tsEverReachableRef = useRef(false);
  const [tunnelEverReachable, setTunnelEverReachable] = useState(false);
  const [tsEverReachable, setTsEverReachable] = useState(false);

  // API key visibility toggle state
  const [visibleKeys, setVisibleKeys] = useState(new Set());

  // Client-side local/remote detection (UI hint only, not a security gate)
  const [isRemoteHost, setIsRemoteHost] = useState(false);
  useEffect(() => {
    if (typeof window !== "undefined")
      setIsRemoteHost(!["localhost", "127.0.0.1", "::1"].includes(window.location.hostname));
  }, []);

  const { copied, copy } = useCopyToClipboard();

  // Security gate: block remote exposure while dashboard uses default password or login is off.
  const isLoginUnsafe = !requireLogin || !hasPassword;
  const unsafeReason = !requireLogin
    ? "Enable \"Require login\" and set a custom password before activating the tunnel."
    : "Change the default dashboard password before activating the tunnel.";

  // Auto-scroll install log
  useEffect(() => {
    if (tsLogRef.current) tsLogRef.current.scrollTop = tsLogRef.current.scrollHeight;
  }, [tsInstallLog]);

  useEffect(() => {
    fetchData();
    loadSettings();
    loadProxyPools();
  }, []);

  // Status poll: only while degraded (not yet reachable). Stop once healthy to avoid spam.
  // Visibility re-check: refresh once when tab becomes visible.
  useEffect(() => {
    const anyEnabled = tunnelEnabled || tsEnabled;
    if (!anyEnabled) return;
    const tunnelHealthy = !tunnelEnabled || tunnelReachable;
    const tsHealthy = !tsEnabled || tsReachable;
    const allHealthy = tunnelHealthy && tsHealthy;
    const onVisible = () => { if (!document.hidden) syncTunnelStatus(); };
    document.addEventListener("visibilitychange", onVisible);
    if (allHealthy) return () => document.removeEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => { if (!document.hidden) syncTunnelStatus(); }, STATUS_POLL_FAST_MS);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [tunnelEnabled, tsEnabled, tunnelReachable, tsReachable]);

  // Browser-side periodic ping: probes tunnel/tailscale URLs directly so UI stays
  // "reachable" even when backend DNS (1.1.1.1) hiccups on *.ts.net or *.trycloudflare.com.
  // Adaptive: slow when healthy, fast when degraded; pause when tab hidden.
  useEffect(() => {
    const probeBoth = async () => {
      if (document.hidden) return;
      if (tunnelEnabled && (tunnelUrl || tunnelPublicUrl)) {
        const ok = await clientPingAny(tunnelPublicUrl, tunnelUrl);
        tunnelClientReachableRef.current = ok;
        if (ok) { tunnelMissRef.current = 0; setTunnelReachable(true); if (!tunnelEverReachableRef.current) { tunnelEverReachableRef.current = true; setTunnelEverReachable(true); } }
        else { tunnelMissRef.current += 1; if (tunnelMissRef.current >= REACHABLE_MISS_THRESHOLD) setTunnelReachable(false); }
      } else {
        tunnelClientReachableRef.current = false;
      }
      if (tsEnabled && tsUrl) {
        const ok = await clientPingUrl(tsUrl);
        tsClientReachableRef.current = ok;
        if (ok) { tsMissRef.current = 0; setTsReachable(true); if (!tsEverReachableRef.current) { tsEverReachableRef.current = true; setTsEverReachable(true); } }
        else { tsMissRef.current += 1; if (tsMissRef.current >= REACHABLE_MISS_THRESHOLD) setTsReachable(false); }
      } else {
        tsClientReachableRef.current = false;
      }
    };
    const anyEnabled = (tunnelEnabled && (tunnelUrl || tunnelPublicUrl)) || (tsEnabled && tsUrl);
    if (!anyEnabled) return;
    probeBoth();
    const tunnelHealthy = !tunnelEnabled || tunnelReachable;
    const tsHealthy = !tsEnabled || tsReachable;
    if (tunnelHealthy && tsHealthy) return;
    const id = setInterval(probeBoth, CLIENT_PING_FAST_MS);
    return () => clearInterval(id);
  }, [tunnelEnabled, tunnelUrl, tunnelPublicUrl, tsEnabled, tsUrl, tunnelReachable, tsReachable]);

  // Client-side reachable only (server no longer probes; watchdog handles backend health).
  // Miss-debounce: only flip to false after N consecutive misses.
  const updateReachable = useCallback((_unused, clientRef, missRef, setter, everRef, everSetter) => {
    const reachable = clientRef.current;
    if (reachable) {
      missRef.current = 0;
      setter(true);
      if (!everRef.current) {
        everRef.current = true;
        everSetter(true);
      }
    } else {
      missRef.current += 1;
      if (missRef.current >= REACHABLE_MISS_THRESHOLD) setter(false);
    }
  }, []);

  // Trust user intent (settingsEnabled): UI stays "enabled" while watchdog restarts process
  const syncTunnelStatus = async () => {
    try {
      const statusRes = await fetch("/api/tunnel/status", { cache: "no-store" });
      if (!statusRes.ok) return;
      const data = await statusRes.json();
      const tEnabled = data.tunnel?.settingsEnabled ?? data.tunnel?.enabled ?? false;
      const tUrl = data.tunnel?.tunnelUrl || "";
      setTunnelUrl(tUrl);
      setTunnelPublicUrl(data.tunnel?.publicUrl || "");
      setTunnelEnabled(tEnabled);
      updateReachable(null, tunnelClientReachableRef, tunnelMissRef, setTunnelReachable, tunnelEverReachableRef, setTunnelEverReachable);

      const tsEn = data.tailscale?.settingsEnabled ?? data.tailscale?.enabled ?? false;
      const tsUrlVal = data.tailscale?.tunnelUrl || "";
      setTsUrl(tsUrlVal);
      setTsEnabled(tsEn);
      updateReachable(null, tsClientReachableRef, tsMissRef, setTsReachable, tsEverReachableRef, setTsEverReachable);
    } catch { /* ignore poll errors */ }
  };

  const loadSettings = async () => {
    setTunnelChecking(true);
    try {
      const [settingsData, statusRes] = await Promise.all([
        useSettingsStore.getState().fetchSettings(),
        fetch("/api/tunnel/status", { cache: "no-store" })
      ]);
      if (settingsData) {
        setRequireApiKey(settingsData.requireApiKey || false);
        setRequireLogin(settingsData.requireLogin !== false);
        setHasPassword(settingsData.hasPassword || false);
        setTunnelDashboardAccess(settingsData.tunnelDashboardAccess || false);
      }
      if (statusRes.ok) {
        const data = await statusRes.json();
        const tEnabled = data.tunnel?.settingsEnabled ?? data.tunnel?.enabled ?? false;
        const tUrl = data.tunnel?.tunnelUrl || "";
        setTunnelUrl(tUrl);
        setTunnelPublicUrl(data.tunnel?.publicUrl || "");
        setTunnelEnabled(tEnabled);
        updateReachable(null, tunnelClientReachableRef, tunnelMissRef, setTunnelReachable, tunnelEverReachableRef, setTunnelEverReachable);

        const tsEn = data.tailscale?.settingsEnabled ?? data.tailscale?.enabled ?? false;
        const tsUrlVal = data.tailscale?.tunnelUrl || "";
        setTsUrl(tsUrlVal);
        setTsEnabled(tsEn);
        updateReachable(null, tsClientReachableRef, tsMissRef, setTsReachable, tsEverReachableRef, setTsEverReachable);
      }
    } catch (error) {
      console.log("Error loading settings:", error);
    } finally {
      setTunnelChecking(false);
    }
  };

  const handleTunnelDashboardAccess = async (value) => {
    try {
      const updated = await useSettingsStore.getState().patchSettings({ tunnelDashboardAccess: value });
      if (updated) setTunnelDashboardAccess(value);
    } catch (error) {
      console.log("Error updating tunnelDashboardAccess:", error);
    }
  };

  const handleRequireApiKey = async (value) => {
    try {
      const updated = await useSettingsStore.getState().patchSettings({ requireApiKey: value });
      if (updated) setRequireApiKey(value);
    } catch (error) {
      console.log("Error updating requireApiKey:", error);
    }
  };

  const fetchData = async () => {
    try {
      const fetchKeys = async () => {
        const res = await fetch("/api/keys");
        if (!res.ok) return [];
        const data = await res.json();
        return data.keys || [];
      };

      let existing = await fetchKeys();
      // Auto-provision a default key for first-time users so the endpoint works out of the box.
      if (existing.length === 0) {
        try {
          const createRes = await fetch("/api/keys", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "Default Key" }),
          });
          if (createRes.ok) existing = await fetchKeys();
        } catch { /* fall through to empty render */ }
      }
      setKeys(existing);
    } catch (error) {
      console.log("Error fetching data:", error);
    } finally {
      setLoading(false);
    }
  };

  const loadProxyPools = async () => {
    setProxyPoolsLoading(true);
    setProxyPoolsError("");
    try {
      const res = await fetch("/api/proxy-pools");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load proxy pools");
      setProxyPools((data.proxyPools || []).map(({ id, name, isActive }) => ({ id, name, isActive })));
    } catch (error) {
      setProxyPoolsError(error.message);
    } finally {
      setProxyPoolsLoading(false);
    }
  };

  // u2500u2500u2500 Cloudflare Tunnel handlers
  // Ping tunnel health until reachable. Race multiple URLs (shortlink + direct) — 1 OK is enough.
  const pingTunnelHealth = async (...urls) => {
    setTunnelLoading(true);
    setTunnelProgress("Waiting for tunnel ready...");
    const targets = urls.filter(Boolean).map((u) => `${u}/api/health`);
    const start = Date.now();
    while (Date.now() - start < TUNNEL_PING_MAX_MS) {
      await new Promise((r) => setTimeout(r, TUNNEL_PING_INTERVAL_MS));
      const ok = await Promise.any(targets.map(async (h) => {
        const p = await fetch(h, { mode: "cors", cache: "no-store" });
        if (p.ok) return true;
        throw new Error("not ready");
      })).catch(() => false);
      if (ok) {
        setTunnelEnabled(true);
        setTunnelLoading(false);
        setTunnelProgress("");
        return true;
      }
      // Every 5 pings (~10s), check if backend process still alive
      if ((Date.now() - start) % 10000 < TUNNEL_PING_INTERVAL_MS) {
        try {
          const statusRes = await fetch("/api/tunnel/status");
          if (statusRes.ok) {
            const status = await statusRes.json();
            if (!status.tunnel?.enabled) {
              setTunnelStatus({ type: "error", message: "Tunnel process stopped unexpectedly." });
              setTunnelLoading(false);
              setTunnelProgress("");
              return false;
            }
          }
        } catch { /* ignore */ }
      }
    }
    setTunnelStatus({ type: "error", message: "Tunnel created but not reachable. Please try again." });
    setTunnelLoading(false);
    setTunnelProgress("");
    return false;
  };

  const handleEnableTunnel = async () => {
    setShowEnableTunnelModal(false);
    setTunnelLoading(true);
    setTunnelStatus(null);
    setTunnelProgress("Creating tunnel...");

    // Poll download progress while enable request is pending
    let polling = true;
    const pollProgress = async () => {
      while (polling) {
        try {
          const r = await fetch("/api/tunnel/status");
          if (r.ok) {
            const s = await r.json();
            if (s.download?.downloading) {
              setTunnelProgress(`Downloading cloudflared... ${s.download.progress}%`);
            } else if (polling) {
              setTunnelProgress("Creating tunnel...");
            }
          }
        } catch { /* ignore */ }
        await new Promise((r) => setTimeout(r, 1000));
      }
    };
    pollProgress();

    try {
      const res = await fetch("/api/tunnel/enable", { method: "POST" });
      polling = false;
      const data = await res.json();
      if (!res.ok) {
        setTunnelStatus({ type: "error", message: data.error || "Failed to enable tunnel" });
        return;
      }

      const url = data.tunnelUrl;
      if (!url) {
        setTunnelStatus({ type: "error", message: "No tunnel URL returned" });
        return;
      }

      setTunnelUrl(url);
      setTunnelPublicUrl(data.publicUrl || "");
      await pingTunnelHealth(data.publicUrl, url);
    } catch (error) {
      setTunnelStatus({ type: "error", message: error.message });
    } finally {
      polling = false;
      setTunnelLoading(false);
      setTunnelProgress("");
    }
  };

  const handleDisableTunnel = async () => {
    setTunnelLoading(true);
    setTunnelStatus(null);
    try {
      const res = await fetch("/api/tunnel/disable", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setTunnelEnabled(false);
        setTunnelUrl("");
        setShowDisableTunnelModal(false);
        setTunnelStatus({ type: "success", message: "Tunnel disabled" });
      } else {
        setTunnelStatus({ type: "error", message: data.error || "Failed to disable tunnel" });
      }
    } catch (error) {
      setTunnelStatus({ type: "error", message: error.message });
    } finally {
      setTunnelLoading(false);
    }
  };

  // u2500u2500u2500 Tailscale handlers
  const checkTailscaleInstalled = async () => {
    setTsInstalled(null);
    try {
      const res = await fetch("/api/tunnel/tailscale-check");
      if (res.ok) {
        const data = await res.json();
        setTsInstalled(data.installed);
        return data;
      }
    } catch { /* ignore */ }
    setTsInstalled(false);
    return { installed: false };
  };

  const handleInstallTailscale = async () => {
    setTsInstalling(true);
    setTsStatus(null);
    setTsInstallLog([]);
    try {
      const res = await fetch("/api/tunnel/tailscale-install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sudoPassword: tsSudoPassword }),
      });
      setTsSudoPassword("");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() || "";
        for (const part of parts) {
          const lines = part.split("\n");
          let event = "progress";
          let data = null;
          for (const line of lines) {
            if (line.startsWith("event: ")) event = line.slice(7).trim();
            if (line.startsWith("data: ")) {
              try { data = JSON.parse(line.slice(6)); } catch { /* skip */ }
            }
          }
          if (!data) continue;
          if (event === "progress") {
            setTsInstallLog((prev) => [...prev.slice(-50), data.message]);
          } else if (event === "done") {
            setTsInstalled(true);
            setTsInstalling(false);
            setShowTsModal(false);
            handleConnectTailscale();
            return;
          } else if (event === "error") {
            setTsStatus({ type: "error", message: data.error || "Install failed" });
          }
        }
      }
    } catch (e) {
      setTsStatus({ type: "error", message: e.message });
    } finally {
      setTsInstalling(false);
    }
  };

  // Ping Tailscale health until reachable
  const pingTsHealth = async (url) => {
    setTsProgress("Waiting for Tailscale ready...");
    const healthUrl = `${url}/api/health`;
    const start = Date.now();
    while (Date.now() - start < TUNNEL_PING_MAX_MS) {
      await new Promise((r) => setTimeout(r, TUNNEL_PING_INTERVAL_MS));
      try {
        const ping = await fetch(healthUrl, { mode: "no-cors", cache: "no-store" });
        if (ping.ok || ping.type === "opaque") return true;
      } catch { /* not ready yet */ }
    }
    return false;
  };

  // Show inline login button instead of auto-opening popup (browsers block popups
  // opened after async work because the user gesture is lost).
  const requestUserAuth = (url, label) => {
    setTsAuthUrl(url);
    setTsAuthLabel(label);
  };

  const clearUserAuth = () => {
    setTsAuthUrl("");
    setTsAuthLabel("");
  };

  const handleConnectTailscale = async () => {
    setShowTsModal(false);
    setTsConnecting(true);
    setTsLoading(true);
    setTsStatus(null);
    setTsProgress("Connecting...");
    clearUserAuth();
    try {
      const res = await fetch("/api/tunnel/tailscale-enable", { method: "POST" });
      const data = await res.json();

      if (res.ok && data.success) {
        setTsUrl(data.tunnelUrl || "");
        const reachable = await pingTsHealth(data.tunnelUrl);
        setTsEnabled(true);
        setTsStatus(reachable ? null : { type: "warning", message: "Connected but not reachable yet." });
        return;
      }

      if (data.needsLogin && data.authUrl) {
        requestUserAuth(data.authUrl, "Open Login Page");
        setTsProgress("Login required — click \"Open Login Page\" to continue");
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 3000));
          try {
            const r2 = await fetch("/api/tunnel/tailscale-check");
            if (r2.ok) {
              const check = await r2.json();
              if (check.loggedIn) {
                clearUserAuth();
                setTsProgress("Starting funnel...");
                const res2 = await fetch("/api/tunnel/tailscale-enable", { method: "POST" });
                const data2 = await res2.json();
                if (res2.ok && data2.success) {
                  setTsUrl(data2.tunnelUrl || "");
                  const ok2 = await pingTsHealth(data2.tunnelUrl);
                  setTsEnabled(true);
                  setTsStatus(ok2 ? null : { type: "warning", message: "Connected but not reachable yet." });
                } else if (data2.funnelNotEnabled && data2.enableUrl) {
                  await pollFunnelEnable(data2.enableUrl);
                } else {
                  setTsStatus({ type: "error", message: data2.error || "Failed to start funnel" });
                }
                return;
              }
            }
          } catch { /* retry */ }
        }
        clearUserAuth();
        setTsStatus({ type: "error", message: "Login timed out. Please try again." });
        return;
      }

      if (data.funnelNotEnabled && data.enableUrl) {
        await pollFunnelEnable(data.enableUrl);
        return;
      }

      setTsStatus({ type: "error", message: data.error || "Failed to connect" });
    } catch (error) {
      setTsStatus({ type: "error", message: error.message });
    } finally {
      setTsLoading(false);
      setTsConnecting(false);
      setTsProgress("");
      clearUserAuth();
    }
  };

  const pollFunnelEnable = async (enableUrl) => {
    requestUserAuth(enableUrl, "Open Funnel Settings");
    setTsProgress("Click \"Open Funnel Settings\" to enable Funnel...");
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const res = await fetch("/api/tunnel/tailscale-enable", { method: "POST" });
        const data = await res.json();
        if (res.ok && data.success) {
          clearUserAuth();
          setTsUrl(data.tunnelUrl || "");
          const ok3 = await pingTsHealth(data.tunnelUrl);
          setTsEnabled(true);
          setTsStatus(ok3 ? null : { type: "warning", message: "Connected but not reachable yet." });
          return;
        }
        if (data.funnelNotEnabled) continue;
        if (data.error) {
          clearUserAuth();
          setTsStatus({ type: "error", message: data.error });
          return;
        }
      } catch { /* retry */ }
    }
    clearUserAuth();
    setTsStatus({ type: "error", message: "Timed out waiting for Funnel to be enabled." });
  };

  const handleDisableTailscale = async () => {
    setTsLoading(true);
    setTsStatus(null);
    try {
      const res = await fetch("/api/tunnel/tailscale-disable", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setTsEnabled(false);
        setTsUrl("");
        setShowDisableTsModal(false);
        setTsStatus({ type: "success", message: "Tailscale disabled" });
      } else {
        setTsStatus({ type: "error", message: data.error || "Failed to disable Tailscale" });
      }
    } catch (e) {
      setTsStatus({ type: "error", message: e.message });
    } finally {
      setTsLoading(false);
    }
  };

  const handleOpenTsModal = async () => {
    setTsStatus(null);
    setTsInstallLog([]);
    const data = await checkTailscaleInstalled();
    if (data?.installed && data?.hasCachedPassword) {
      handleConnectTailscale();
    } else {
      setShowTsModal(true);
    }
  };

  const closeAddModal = () => {
    setShowAddModal(false);
    setNewKeyName("");
    setNewKeyLimits(limitFormFromKey(null));
    setNewKeyProxyPoolId(null);
    setCreateKeyError("");
  };

  const handleCreateKey = async () => {
    if (!newKeyName.trim() || creatingKey) return;
    const invalid = limitFormError(newKeyLimits);
    if (invalid) return setCreateKeyError(invalid);

    setCreatingKey(true);
    setCreateKeyError("");
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newKeyName, proxyPoolId: newKeyProxyPoolId, ...limitPayloadFromForm(newKeyLimits) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to create API key");
      setCreatedKey(data.key);
      await fetchData();
      closeAddModal();
    } catch (error) {
      setCreateKeyError(error.message);
    } finally {
      setCreatingKey(false);
    }
  };

  const handleDeleteKey = async (id) => {
    setConfirmState({
      title: "Delete API Key",
      message: "Delete this API key?",
      onConfirm: async () => {
        setConfirmState(null);
        try {
          const res = await fetch(`/api/keys/${id}`, { method: "DELETE" });
          if (res.ok) {
            setKeys(keys.filter((k) => k.id !== id));
            setVisibleKeys(prev => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
          }
        } catch (error) {
          console.log("Error deleting key:", error);
        }
      }
    });
  };

  const handleToggleKey = async (id, isActive) => {
    try {
      const res = await fetch(`/api/keys/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      if (res.ok) {
        setKeys(prev => prev.map(k => k.id === id ? { ...k, isActive } : k));
      }
    } catch (error) {
      console.log("Error toggling key:", error);
    }
  };

  const handleFastModeChange = async (id, fastMode) => {
    setFastModeSaving(id);
    setFastModeError("");
    try {
      const res = await fetch(`/api/keys/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fastMode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update Fast mode");
      setKeys(prev => prev.map(key => key.id === id ? { ...key, fastMode: data.key.fastMode } : key));
    } catch (error) {
      setFastModeError(error.message);
    } finally {
      setFastModeSaving(null);
    }
  };

  const saveKeyProxy = async (id, proxyPoolId) => {
    const res = await fetch(`/api/keys/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proxyPoolId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to update key proxy");
    setKeys(prev => prev.map(key => key.id === id ? { ...key, proxyPoolId: data.key.proxyPoolId } : key));
    setProxyErrors(prev => ({ ...prev, [id]: "" }));
  };

  const handleKeyProxyChange = async (id, proxyPoolId) => {
    setProxySaving(id);
    setProxyErrors(prev => ({ ...prev, [id]: "" }));
    try {
      await saveKeyProxy(id, proxyPoolId);
    } catch (error) {
      setProxyErrors(prev => ({ ...prev, [id]: error.message }));
    } finally {
      setProxySaving(null);
    }
  };

  const handleBulkProxyChange = async (poolIds) => {
    setProxySaving("bulk");
    setBulkProxyError("");
    try {
      let failed = 0;
      for (const [index, key] of keys.entries()) {
        try {
          await saveKeyProxy(key.id, poolIds[index % poolIds.length]);
        } catch (error) {
          failed += 1;
          setProxyErrors(prev => ({ ...prev, [key.id]: error.message }));
        }
      }
      if (failed) setBulkProxyError(`Updated ${keys.length - failed} of ${keys.length} keys. ${failed} failed; see key errors below. Retry or close to review.`);
      else setShowBulkProxyModal(false);
    } finally {
      setProxySaving(null);
    }
  };

  // Save a key's access (restricted flag + allow list).
  const handleUpdateKeyAccess = async (id, access) => {
    try {
      const res = await fetch(`/api/keys/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ access }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.key) {
        setKeys(prev => prev.map(k => k.id === id ? { ...k, access: data.key.access } : k));
      } else {
        console.log("Error updating key access:", data.error || res.status);
      }
    } catch (error) {
      console.log("Error updating key access:", error);
    }
  };

  const handleEditKey = (key) => {
    setEditKey(key);
    setEditName(key.name || "");
    setEditNote(key.note || "");
    setEditLimits(limitFormFromKey(key));
    setEditError("");
  };

  // Save the key's editable metadata (name + free-text note).
  const handleSaveKeyEdit = async () => {
    if (!editKey || !editName.trim()) return;
    const invalid = limitFormError(editLimits);
    if (invalid) return setEditError(invalid);
    try {
      const res = await fetch(`/api/keys/${editKey.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName.trim(), note: editNote.trim(), ...limitPayloadFromForm(editLimits) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.key) {
        // Refetch so the usage meter reflects the new limit's period.
        await fetchData();
        setEditKey(null);
        setEditError("");
      } else {
        setEditError(data.error || "Failed to save key");
      }
    } catch (error) {
      console.log("Error updating key:", error);
      setEditError("Failed to save key");
    }
  };

  const maskKey = (fullKey) => {
    if (!fullKey || fullKey.length <= 10) return fullKey || "";
    return fullKey.slice(0, 6) + "•".repeat(fullKey.length - 10) + fullKey.slice(-4);
  };

  const toggleKeyVisibility = (keyId) => {
    setVisibleKeys(prev => {
      const next = new Set(prev);
      if (next.has(keyId)) next.delete(keyId);
      else next.add(keyId);
      return next;
    });
  };

  const [baseUrl, setBaseUrl] = useState("/v1");

  // Hydration fix: Only access window on client side
  useEffect(() => {
    if (typeof window !== "undefined") {
      setBaseUrl(`${window.location.origin}/v1`);
    }
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col gap-8">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  const currentEndpoint = baseUrl;
  const keyProxyGuidance = "Key proxies override inference routing and block requests if the proxy fails. Token refresh and background tasks keep existing routing. Use the same stable proxy for each Codex/OpenAI account.";

  const renderProxySelect = (id, value, onChange, disabled = false, compactLabel = "") => {
    const assignedPool = proxyPools.find(pool => pool.id === value);
    const unavailable = value && !assignedPool?.isActive;
    const poolsLoaded = !proxyPoolsLoading && !proxyPoolsError;
    return (
      <div className={compactLabel ? "w-40 max-w-full shrink-0 sm:w-44" : "flex flex-col gap-1.5 max-w-sm"}>
        <label htmlFor={id} className={compactLabel ? "sr-only" : "text-sm font-medium text-text-main"}>{compactLabel || "Proxy pool"}</label>
        <select
          id={id}
          value={value ?? ""}
          onChange={event => onChange(event.target.value || null)}
          disabled={disabled || proxyPoolsLoading || !!proxyPoolsError}
          aria-describedby={unavailable && poolsLoaded ? `${id}-hint` : undefined}
          title={assignedPool?.name || (value ? "Assigned pool unavailable" : "Inherit account/global proxy")}
          className={`w-full min-w-0 truncate px-2 text-base sm:text-xs text-text-main bg-surface-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed ${compactLabel ? "h-9" : "py-2.5"}`}
        >
          <option value="">{compactLabel ? "Inherit proxy" : "Inherit account/global proxy"}</option>
          {unavailable && (
            <option value={value} disabled>
              {assignedPool ? `${assignedPool.name} (inactive)` : `Assigned pool (${poolsLoaded ? "unavailable" : "not loaded"})`}
            </option>
          )}
          {proxyPools.filter(pool => pool.isActive).map(pool => (
            <option key={pool.id} value={pool.id}>{pool.name}</option>
          ))}
        </select>
        {unavailable && poolsLoaded && !compactLabel && (
          <p id={`${id}-hint`} className="text-xs text-orange-500">
            Assigned pool is unavailable. Requests stay blocked until the pool is restored or changed.
          </p>
        )}
      </div>
    );
  };

  const renderProxyPoolsStatus = () => proxyPoolsLoading ? (
    <p role="status" className="text-sm text-text-muted">Loading proxy pools…</p>
  ) : proxyPoolsError ? (
    <div role="alert" className="text-sm text-red-500 flex flex-wrap items-center gap-2">
      {proxyPoolsError}
      <Button variant="ghost" size="sm" onClick={loadProxyPools}>Retry</Button>
    </div>
  ) : !proxyPools.some(pool => pool.isActive) ? (
    <p className="text-sm text-text-muted">No active proxy pools. Inherited routing is still available.</p>
  ) : null;

  return (
    <div className="flex flex-col gap-8">
      {/* Endpoint Card */}
      <Card className="lg-pane">
        <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">api</span>
          API Endpoint
        </h2>

        {/* Endpoint rows */}
        <div className="flex flex-col gap-2.5">
          {/* Local */}
          <EndpointRow
            label="Local"
            url={currentEndpoint}
            copyId="local_url"
            copied={copied}
            onCopy={copy}
          />
          {/* Cloudflare Tunnel */}
          <div className="flex items-center gap-2">
            <span className={`flex h-9 shrink-0 items-center text-xs font-mono min-w-[88px] ${
              tunnelEnabled ? "text-primary" : "text-text-muted"
            }`}>Tunnel</span>
            {tunnelEnabled && !tunnelLoading && tunnelReachable ? (
              <>
                <Input value={`${tunnelPublicUrl || tunnelUrl}/v1`} readOnly aria-label="Tunnel endpoint URL" className="flex-1 font-mono text-sm" inputClassName="h-9 py-0" />
                <button
                  type="button"
                  aria-label="Copy tunnel URL"
                  onClick={() => copy(`${tunnelPublicUrl || tunnelUrl}/v1`, "tunnel_url")}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-black/5 hover:text-primary dark:hover:bg-white/5"
                >
                  <span className="material-symbols-outlined text-[18px]">{copied === "tunnel_url" ? "check" : "content_copy"}</span>
                </button>
                <button
                  onClick={() => setShowDisableTunnelModal(true)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-red-500 transition-colors hover:bg-red-500/10"
                  title="Disable Tunnel" aria-label="Disable tunnel"
                >
                  <span className="material-symbols-outlined text-[18px]">power_settings_new</span>
                </button>
              </>
            ) : tunnelEnabled && !tunnelLoading && !tunnelReachable ? (
              <>
                <div className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-amber-300 bg-amber-500/5 px-3 text-sm text-amber-600 dark:border-amber-800 dark:text-amber-400">
                  <span className="material-symbols-outlined animate-spin text-sm">progress_activity</span>
                  {tunnelEverReachable ? "Tunnel reconnecting..." : "Tunnel checking..."}
                </div>
                <button
                  onClick={() => setShowDisableTunnelModal(true)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-red-500 transition-colors hover:bg-red-500/10"
                  title="Disable Tunnel" aria-label="Disable tunnel"
                >
                  <span className="material-symbols-outlined text-[18px]">power_settings_new</span>
                </button>
              </>
            ) : tunnelLoading ? (
              <>
                <div className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 text-sm text-text-muted">
                  <span className="material-symbols-outlined animate-spin text-sm">progress_activity</span>
                  {tunnelProgress || "Creating tunnel..."}
                </div>
                <button
                  onClick={() => { setTunnelLoading(false); setTunnelProgress(""); }}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-red-500 transition-colors hover:bg-red-500/10"
                  title="Stop" aria-label="Stop"
                >
                  <span className="material-symbols-outlined text-[18px]">power_settings_new</span>
                </button>
              </>
            ) : tunnelStatus?.type === "error" ? (
              <>
                <div className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-red-300 bg-red-500/5 px-3 text-sm text-red-600 dark:border-red-800 dark:text-red-400">
                  <span className="material-symbols-outlined text-sm">error</span>
                  {tunnelStatus.message}
                </div>
                <Button size="md" variant="primary" icon="cloud_upload" className="lg-btn-compact" onClick={() => setShowEnableTunnelModal(true)}>Enable</Button>
              </>
            ) : tunnelChecking ? (
              <>
                <div className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 text-sm text-text-muted">
                  <span className="material-symbols-outlined animate-spin text-sm">progress_activity</span>
                  Checking...
                </div>
                <button
                  onClick={() => setTunnelChecking(false)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-red-500 transition-colors hover:bg-red-500/10"
                  title="Stop" aria-label="Stop"
                >
                  <span className="material-symbols-outlined text-[18px]">power_settings_new</span>
                </button>
              </>
            ) : (
              <Button
                size="md"
                variant="primary"
                icon="cloud_upload"
                className="lg-btn-compact"
                onClick={() => {
                  if (isLoginUnsafe) {
                    setTunnelStatus({ type: "error", message: `Security required: ${unsafeReason}` });
                    return;
                  }
                  if (!requireApiKey) {
                    setTunnelStatus({ type: "error", message: "Security required: Enable \"Require API key\" before activating the tunnel." });
                    return;
                  }
                  setShowEnableTunnelModal(true);
                }}
              >
                Enable
              </Button>
            )}
          </div>
          {/* Tailscale */}
          <div className="flex items-center gap-2">
            <span className={`flex h-9 shrink-0 items-center text-xs font-mono min-w-[88px] ${
              tsEnabled ? "text-primary" : "text-text-muted"
            }`}>Tailscale</span>
            {tsEnabled && !tsLoading && tsReachable ? (
              <>
                <Input value={`${tsUrl}/v1`} readOnly aria-label="Tailscale endpoint URL" className="flex-1 font-mono text-sm" inputClassName="h-9 py-0" />
                <button
                  type="button"
                  aria-label="Copy Tailscale URL"
                  onClick={() => copy(`${tsUrl}/v1`, "ts_url")}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-black/5 hover:text-primary dark:hover:bg-white/5"
                >
                  <span className="material-symbols-outlined text-[18px]">{copied === "ts_url" ? "check" : "content_copy"}</span>
                </button>
                <button
                  onClick={() => setShowDisableTsModal(true)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-red-500 transition-colors hover:bg-red-500/10"
                  title="Disable Tailscale" aria-label="Disable Tailscale"
                >
                  <span className="material-symbols-outlined text-[18px]">power_settings_new</span>
                </button>
              </>
            ) : tsEnabled && !tsLoading && !tsReachable ? (
              <>
                <div className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-amber-300 bg-amber-500/5 px-3 text-sm text-amber-600 dark:border-amber-800 dark:text-amber-400">
                  <span className="material-symbols-outlined animate-spin text-sm">progress_activity</span>
                  {tsEverReachable ? "Tailscale reconnecting..." : "Tailscale checking..."}
                </div>
                <button
                  onClick={() => setShowDisableTsModal(true)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-red-500 transition-colors hover:bg-red-500/10"
                  title="Disable Tailscale" aria-label="Disable Tailscale"
                >
                  <span className="material-symbols-outlined text-[18px]">power_settings_new</span>
                </button>
              </>
            ) : (tsLoading || tsConnecting) ? (
              <>
                <div className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 text-sm text-text-muted">
                  <span className="material-symbols-outlined animate-spin text-sm">progress_activity</span>
                  {tsProgress || "Connecting..."}
                </div>
                {tsAuthUrl && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="open_in_new"
                    onClick={() => window.open(tsAuthUrl, "tailscale_auth", "width=600,height=700,noopener,noreferrer")}
                  >
                    {tsAuthLabel || "Open"}
                  </Button>
                )}
                <button
                  onClick={() => { setTsLoading(false); setTsConnecting(false); setTsProgress(""); clearUserAuth(); }}
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg text-red-500 transition-colors hover:bg-red-500/10"
                  title="Stop" aria-label="Stop"
                >
                  <span className="material-symbols-outlined text-[18px]">power_settings_new</span>
                </button>
              </>
            ) : tsStatus?.type === "error" ? (
              <>
                <div className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-red-300 bg-red-500/5 px-3 text-sm text-red-600 dark:border-red-800 dark:text-red-400">
                  <span className="material-symbols-outlined text-sm">error</span>
                  {tsStatus.message}
                </div>
                <Button size="md" variant="primary" icon="vpn_lock" className="lg-btn-compact" onClick={handleOpenTsModal}>Enable</Button>
              </>
            ) : (
              <Button
                size="md"
                variant="primary"
                icon="vpn_lock"
                onClick={() => {
                  if (isLoginUnsafe) {
                    setTsStatus({ type: "error", message: `Security required: ${unsafeReason}` });
                    return;
                  }
                  handleOpenTsModal();
                }}
                className="lg-btn-compact bg-linear-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 text-white!"
              >
                Enable
              </Button>
            )}
          </div>
        </div>

        {/* Pre-enable security gate banner */}
        {isLoginUnsafe && !tunnelEnabled && !tsEnabled && (
          <div className="mt-4">
            <SecurityWarning
              message={unsafeReason}
              action={{ label: "Open settings", href: "/dashboard/profile" }}
            />
          </div>
        )}

        {/* Security warnings when tunnel or tailscale is active */}
        {(tunnelEnabled || tsEnabled) && (
          <div className="mt-4 flex flex-col gap-2">
            {!requireApiKey && (
              <SecurityWarning
                message="Require API key is disabled — your endpoint is publicly accessible without authentication."
                action={{ label: "Enable", href: "#require-api-key" }}
              />
            )}
            {(!requireLogin || !hasPassword) && (
              <SecurityWarning
                message={
                  !requireLogin
                    ? "Require login is disabled — anyone can access your dashboard via tunnel."
                    : "Dashboard uses the default password — change it in Profile settings."
                }
                action={{
                  label: !requireLogin ? "Enable" : "Change password",
                  href: "/dashboard/profile",
                }}
              />
            )}
          </div>
        )}

        {/* Tunnel dashboard access option */}
        {(tunnelEnabled || tsEnabled) && (
          <div className="mt-4 pt-4 border-t border-border flex items-center gap-3">
            <Toggle
              checked={tunnelDashboardAccess}
              onChange={() => handleTunnelDashboardAccess(!tunnelDashboardAccess)}
            />
            <div className="flex items-center gap-1.5">
              <p className="font-medium text-sm">Allow dashboard access via tunnel</p>
              <Tooltip text="When enabled, the dashboard can be accessed through your tunnel or Tailscale URL (login still required). When disabled, dashboard access via tunnel/Tailscale is completely blocked." />
            </div>
          </div>
        )}
      </Card>

      {/* API Keys */}
      <Card id="require-api-key" className="lg-pane">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">vpn_key</span>
            API Keys
          </h2>
          <div className="flex flex-wrap gap-2 sm:justify-end">
            {keys.length > 0 && (
              <Button
                variant="secondary"
                icon="lan"
                disabled={proxySaving !== null || proxyPoolsLoading || !!proxyPoolsError}
                onClick={() => { setBulkProxyError(""); setShowBulkProxyModal(true); }}
              >
                Apply Proxy
              </Button>
            )}
            <Button icon="add" onClick={() => setShowAddModal(true)}>
              Create Key
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between pb-4 mb-4 border-b border-border">
          <div>
            <p className="font-medium">Require API key</p>
            <p className="text-sm text-text-muted">
              Requests without a valid key will be rejected
            </p>
          </div>
          <Toggle
            checked={requireApiKey}
            onChange={() => handleRequireApiKey(!requireApiKey)}
          />
        </div>

        {isRemoteHost && !requireApiKey && (
          <div className="mb-4 -mt-2">
            <SecurityWarning message="Endpoint is exposed without an API key." />
          </div>
        )}

        <p className="text-sm text-text-muted mb-4">
          Fast mode: OFF forces normal speed, ON follows the client, FORCE always requests priority. Priority uses more quota.
        </p>
        {fastModeError && <p role="alert" className="text-sm text-red-500 mb-4">{fastModeError}</p>}

        <div className="text-sm text-text-muted space-y-2 mb-4">
          <p>
            {keyProxyGuidance}
            {" "}<a href="/dashboard/proxy-pools" className="text-primary underline">Manage proxy pools</a>
          </p>
          {renderProxyPoolsStatus()}
        </div>

        {keys.length === 0 ? (
          <div className="text-center py-12">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 text-primary mb-4">
              <span className="material-symbols-outlined text-[32px]">vpn_key</span>
            </div>
            <p className="text-text-main font-medium mb-1">No API keys yet</p>
            <p className="text-sm text-text-muted mb-4">Create your first API key to get started</p>
            <Button icon="add" onClick={() => setShowAddModal(true)}>
              Create Key
            </Button>
          </div>
        ) : (
          <div className="flex flex-col">
            {keys.map((key) => (
              <div
                key={key.id}
                className={`group grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 py-3.5 border-b border-black/[0.03] dark:border-white/[0.03] last:border-b-0 ${key.isActive === false ? "opacity-60" : ""}`}
              >
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="truncate text-sm font-medium">{key.name}</p>
                    {key.isActive === false && (
                      <span className="rounded-full bg-orange-500/10 px-2 py-0.5 text-[10px] font-medium text-orange-600 dark:text-orange-400">Paused</span>
                    )}
                    <KeyLimitBadge status={key.limitStatus} />
                  </div>
                  <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
                    <code className="min-w-0 break-all font-mono text-xs text-text-muted">
                      {visibleKeys.has(key.id) ? key.key : maskKey(key.key)}
                    </code>
                    <div className="flex shrink-0 items-center">
                      <button
                        type="button"
                        aria-label={visibleKeys.has(key.id) ? "Hide key" : "Show key"}
                        onClick={() => toggleKeyVisibility(key.id)}
                        className="flex size-7 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-black/5 hover:text-primary dark:hover:bg-white/5"
                        title={visibleKeys.has(key.id) ? "Hide key" : "Show key"}
                      >
                        <span className="material-symbols-outlined text-[16px]">
                          {visibleKeys.has(key.id) ? "visibility_off" : "visibility"}
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label="Copy API key"
                        onClick={() => copy(key.key, key.id)}
                        className="flex size-7 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-black/5 hover:text-primary dark:hover:bg-white/5"
                      >
                        <span className="material-symbols-outlined text-[16px]">
                          {copied === key.id ? "check" : "content_copy"}
                        </span>
                      </button>
                    </div>
                  </div>
                  {key.note && (
                    <p className="mt-1.5 truncate text-xs text-text-muted" title={key.note}>{key.note}</p>
                  )}
                </div>
                <div className="flex w-full min-w-0 flex-col gap-1 sm:w-auto sm:shrink-0 sm:items-end pt-0.5">
                  <div className="flex w-full flex-wrap items-center justify-end gap-2" aria-busy={proxySaving === key.id || proxySaving === "bulk"}>
                    {renderProxySelect(`key-proxy-${key.id}`, key.proxyPoolId, value => handleKeyProxyChange(key.id, value), proxySaving !== null, `Proxy pool for ${key.name}`)}
                    <button
                      type="button"
                      aria-label={`Fast mode for ${key.name}: ${key.fastMode.toUpperCase()}. Click to set ${FAST_MODES[(FAST_MODES.indexOf(key.fastMode) + 1) % FAST_MODES.length].toUpperCase()}`}
                      aria-busy={fastModeSaving === key.id}
                      disabled={fastModeSaving !== null}
                      onClick={() => handleFastModeChange(key.id, FAST_MODES[(FAST_MODES.indexOf(key.fastMode) + 1) % FAST_MODES.length])}
                      title={fastModeSaving === key.id ? "Saving Fast mode…" : `${key.fastMode.toUpperCase()}: ${key.fastMode === "off" ? "Force normal speed" : key.fastMode === "on" ? "Follow client request" : "Request Fast unless client asks for Ultrafast"}`}
                      className={`inline-flex h-9 items-center justify-center gap-1 px-2 rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 disabled:cursor-wait ${key.fastMode === "force" ? "bg-primary/20 text-primary ring-1 ring-primary" : key.fastMode === "on" ? "bg-primary/10 text-primary hover:bg-primary/20" : "text-text-muted hover:bg-black/5 dark:hover:bg-white/5"}`}
                    >
                      <span aria-hidden="true" className={`material-symbols-outlined text-[22px] ${key.fastMode !== "off" ? "fill-1" : ""}`}>bolt</span>
                      <span className="text-[10px] font-semibold text-text-main">{key.fastMode.toUpperCase()}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit API key ${key.name}`}
                      onClick={() => handleEditKey(key)}
                      title="Edit key"
                      className="flex size-8 items-center justify-center rounded-full text-text-muted opacity-100 transition-all hover:bg-black/5 hover:text-primary sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 dark:hover:bg-white/5"
                    >
                      <span className="material-symbols-outlined text-[18px]">edit</span>
                    </button>
                    <Toggle
                      size="sm"
                      checked={key.isActive ?? true}
                      onChange={(checked) => {
                        if (key.isActive && !checked) {
                          setConfirmState({
                            title: "Pause API Key",
                            message: `Pause API key "${key.name}"?\n\nThis key will stop working immediately but can be resumed later.`,
                            onConfirm: async () => {
                              setConfirmState(null);
                              handleToggleKey(key.id, checked);
                            }
                          });
                        } else {
                          handleToggleKey(key.id, checked);
                        }
                      }}
                      title={key.isActive ? "Pause key" : "Resume key"}
                    />
                    <button
                      type="button"
                      aria-label={`Delete API key ${key.name}`}
                      onClick={() => handleDeleteKey(key.id)}
                      className="flex size-8 items-center justify-center rounded-full text-red-500 opacity-100 transition-all hover:bg-red-500/10 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                    >
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                  {proxySaving === key.id && <p role="status" className="text-xs text-text-muted">Saving proxy…</p>}
                  {key.proxyPoolId && !proxyPoolsLoading && !proxyPoolsError && !proxyPools.some(pool => pool.id === key.proxyPoolId && pool.isActive) && (
                    <p id={`key-proxy-${key.id}-hint`} className="text-xs text-orange-500 sm:max-w-xs">Assigned pool unavailable. Requests stay blocked.</p>
                  )}
                  {proxyErrors[key.id] && <p role="alert" className="text-sm text-red-500 sm:max-w-xs">{proxyErrors[key.id]}</p>}
                </div>
                <div className="sm:col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <span className="text-xs text-text-muted">
                    Created {new Date(key.createdAt).toLocaleDateString()}
                  </span>
                  <KeyLimitMeter status={key.limitStatus} />
                  <KeyAccessControls
                    inline
                    apiKey={key}
                    onChange={(access) => handleUpdateKeyAccess(key.id, access)}
                    onRequestRestrict={() => setConfirmState({
                      title: "Restrict API Key",
                      message: `Restrict API key "${key.name}"?\n\nIt will only be able to call the combos and models you add. Until you add one, it can call nothing.`,
                      onConfirm: async () => {
                        setConfirmState(null);
                        handleUpdateKeyAccess(key.id, { restricted: true, allow: key.access?.allow || [] });
                      }
                    })}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        isOpen={showBulkProxyModal}
        title={`Apply Proxy (${keys.length} keys)`}
        onClose={() => { if (proxySaving === null) setShowBulkProxyModal(false); }}
      >
        <div
          ref={bulkProxyDialogRef}
          role="dialog"
          aria-label={`Apply Proxy (${keys.length} keys)`}
          aria-modal="true"
          tabIndex={-1}
          className="flex flex-col gap-3 outline-none"
          onKeyDown={event => {
            if (event.key !== "Tab") return;
            const buttons = [...event.currentTarget.querySelectorAll("button:not(:disabled)")];
            const active = document.activeElement;
            if (!buttons.includes(active) || active === buttons[event.shiftKey ? 0 : buttons.length - 1]) {
              event.preventDefault();
              buttons[event.shiftKey ? buttons.length - 1 : 0]?.focus();
            }
          }}
        >
          <p className="text-sm text-text-muted">Apply to all keys, including paused keys. One-to-one assigns active pools in order, repeating when needed.</p>
          <div className="flex flex-col gap-1">
            <Button variant="ghost" icon="sync_alt" className="justify-start" disabled={proxySaving !== null || !proxyPools.some(pool => pool.isActive)} onClick={() => handleBulkProxyChange(proxyPools.filter(pool => pool.isActive).map(pool => pool.id))}>
              One-to-one (rotate)
            </Button>
            <Button variant="ghost" icon="link_off" className="justify-start" disabled={proxySaving !== null} onClick={() => handleBulkProxyChange([null])}>
              Inherit account/global proxy (all keys)
            </Button>
            {proxyPools.map(pool => (
              <Button key={pool.id} variant="ghost" icon="lan" className="justify-start" disabled={proxySaving !== null || !pool.isActive} onClick={() => handleBulkProxyChange([pool.id])}>
                <span className="truncate">{pool.name}{pool.isActive ? "" : " (inactive)"}</span>
              </Button>
            ))}
          </div>
          {proxySaving === "bulk" && <p role="status" className="text-sm text-text-muted">Applying proxy assignments…</p>}
          {bulkProxyError && <p role="alert" className="text-sm text-red-500">{bulkProxyError}</p>}
          <Button variant="ghost" fullWidth disabled={proxySaving !== null} onClick={() => setShowBulkProxyModal(false)}>Close</Button>
        </div>
      </Modal>

      {/* Add Key Modal */}
      <Modal
        isOpen={showAddModal}
        title="Create API Key"
        onClose={() => { if (!creatingKey) closeAddModal(); }}
      >
        <div className="flex flex-col gap-4">
          <Input
            label="Key Name"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            placeholder="Production Key"
            disabled={creatingKey}
          />
          {renderProxySelect("new-key-proxy", newKeyProxyPoolId, setNewKeyProxyPoolId, creatingKey)}
          <p className="text-sm text-text-muted">
            {keyProxyGuidance}
          </p>
          {renderProxyPoolsStatus()}
          <div className="border-t border-black/5 pt-4 dark:border-white/10">
            <KeyLimitFields idPrefix="new-key" value={newKeyLimits} onChange={(v) => { setNewKeyLimits(v); setCreateKeyError(""); }} />
          </div>
          {createKeyError && <p role="alert" className="text-sm text-red-500">{createKeyError}</p>}
          <div className="flex gap-2">
            <Button onClick={handleCreateKey} fullWidth disabled={!newKeyName.trim()} loading={creatingKey}>
              {creatingKey ? "Creating…" : "Create"}
            </Button>
            <Button
              onClick={closeAddModal}
              variant="ghost"
              fullWidth
              disabled={creatingKey}
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Key Modal */}
      <Modal
        isOpen={!!editKey}
        title="Edit API Key"
        onClose={() => setEditKey(null)}
      >
        <div className="flex flex-col gap-4">
          <Input
            label="Key Name"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            placeholder="Production Key"
            maxLength={API_KEY_NAME_MAX_LENGTH}
            required
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="key-note" className="text-sm font-medium text-text-main">Note</label>
            <textarea
              id="key-note"
              rows={3}
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="What is this key used for?"
              maxLength={API_KEY_NOTE_MAX_LENGTH}
              className="w-full resize-y rounded-[14px] lg-inset px-3.5 py-2.5 text-sm text-text-main placeholder-text-muted/70 focus:outline-none focus:ring-2 focus:ring-brand-500/25 focus:border-brand-500/40 transition-all duration-200 ease-out"
            />
            <p className="text-xs text-text-muted">{editNote.length}/{API_KEY_NOTE_MAX_LENGTH}</p>
          </div>
          <div className="border-t border-black/5 pt-4 dark:border-white/10">
            <KeyLimitFields idPrefix="edit-key" value={editLimits} onChange={(v) => { setEditLimits(v); setEditError(""); }} />
          </div>
          {editError && <p className="text-xs text-red-500">{editError}</p>}
          <div className="flex gap-2">
            <Button onClick={handleSaveKeyEdit} fullWidth disabled={!editName.trim()}>
              Save
            </Button>
            <Button onClick={() => setEditKey(null)} variant="ghost" fullWidth>
              Cancel
            </Button>
          </div>
        </div>
      </Modal>

      {/* Created Key Modal */}
      <Modal
        isOpen={!!createdKey}
        title="API Key Created"
        onClose={() => setCreatedKey(null)}
      >
        <div className="flex flex-col gap-4">
          <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
            <p className="text-sm text-yellow-800 dark:text-yellow-200 mb-2 font-medium">
              Save this key now!
            </p>
            <p className="text-sm text-yellow-600 dark:text-yellow-300">
              Store this key securely. You can view or copy it later from the API Keys list.
            </p>
          </div>
          <div className="flex gap-2">
            <Input
              value={createdKey || ""}
              readOnly
              className="flex-1 font-mono text-sm"
            />
            <Button
              variant="secondary"
              icon={copied === "created_key" ? "check" : "content_copy"}
              onClick={() => copy(createdKey, "created_key")}
            >
              {copied === "created_key" ? "Copied!" : "Copy"}
            </Button>
          </div>
          <Button onClick={() => setCreatedKey(null)} fullWidth>
            Done
          </Button>
        </div>
      </Modal>

      {/* Enable Tunnel Modal */}
      <Modal
        isOpen={showEnableTunnelModal}
        title="Enable Tunnel"
        onClose={() => setShowEnableTunnelModal(false)}
      >
        <div className="flex flex-col gap-4">
          <div className="bg-surface-2 border border-border-subtle rounded-lg p-4">
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-primary">cloud_upload</span>
              <div>
                <p className="text-sm text-text-main font-medium mb-1">
                  Cloudflare Tunnel
                </p>
                <p className="text-sm text-text-muted">
                  Expose your local 9Router to the internet. No port forwarding, no static IP needed. Share endpoint URL with your team or use it in Cursor, Cline, and other AI tools from anywhere.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {TUNNEL_BENEFITS.map((benefit) => (
              <div key={benefit.title} className="flex flex-col items-center text-center p-3 rounded-lg bg-sidebar/50">
                <span className="material-symbols-outlined text-xl text-primary mb-1">{benefit.icon}</span>
                <p className="text-xs font-semibold">{benefit.title}</p>
                <p className="text-xs text-text-muted">{benefit.desc}</p>
              </div>
            ))}
          </div>

          <p className="text-xs text-text-muted">
            Requires outbound port 7844 (TCP/UDP). Connection may take 10-30s.
          </p>

          <div className="flex gap-2">
            <Button onClick={handleEnableTunnel} fullWidth>
              Start Tunnel
            </Button>
            <Button onClick={() => setShowEnableTunnelModal(false)} variant="ghost" fullWidth>Cancel</Button>
          </div>
        </div>
      </Modal>

      {/* Disable Cloudflare Tunnel Modal */}
      <Modal
        isOpen={showDisableTunnelModal}
        title="Disable Tunnel" aria-label="Disable tunnel"
        onClose={() => !tunnelLoading && setShowDisableTunnelModal(false)}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-text-muted">The Cloudflare tunnel will be disconnected. Remote access via tunnel URL will stop working.</p>
          <div className="flex gap-2">
            <Button onClick={handleDisableTunnel} fullWidth disabled={tunnelLoading} variant="danger">
              {tunnelLoading ? "Disabling..." : "Disable"}
            </Button>
            <Button onClick={() => setShowDisableTunnelModal(false)} variant="ghost" fullWidth disabled={tunnelLoading}>Cancel</Button>
          </div>
        </div>
      </Modal>

      {/* Tailscale Modal */}
      <Modal
        isOpen={showTsModal}
        title="Tailscale Funnel"
        onClose={() => { if (!tsInstalling) { setShowTsModal(false); setTsSudoPassword(""); setTsStatus(null); } }}
      >
        <div className="flex flex-col gap-4">
          {/* Checking state */}
          {tsInstalled === null && (
            <p className="text-sm text-text-muted flex items-center gap-2">
              <span className="material-symbols-outlined animate-spin text-sm">progress_activity</span>
              Checking...
            </p>
          )}

          {/* Not installed */}
          {tsInstalled === false && !tsInstalling && (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-text-muted">Tailscale is not installed. Install it to enable Funnel.</p>
              <div className="flex gap-2">
                <Button onClick={handleInstallTailscale} fullWidth>
                  Install Tailscale
                </Button>
                <Button onClick={() => setShowTsModal(false)} variant="ghost" fullWidth>Cancel</Button>
              </div>
            </div>
          )}

          {/* Installing with progress log */}
          {tsInstalling && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-sm text-text-muted">
                <span className="material-symbols-outlined animate-spin text-sm">progress_activity</span>
                Installing Tailscale...
              </div>
              {tsInstallLog.length > 0 && (
                <div ref={tsLogRef} className="bg-black/5 dark:bg-white/5 rounded p-2 max-h-40 overflow-y-auto font-mono text-xs text-text-muted">
                  {tsInstallLog.map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Installed: show Connect button */}
          {tsInstalled === true && !tsInstalling && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
                <span className="material-symbols-outlined text-[16px]">check_circle</span>
                Tailscale installed
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={() => handleConnectTailscale()}
                  fullWidth
                >
                  Connect
                </Button>
                <Button onClick={() => setShowTsModal(false)} variant="ghost" fullWidth>Cancel</Button>
              </div>
            </div>
          )}

          {tsStatus && <StatusAlert status={tsStatus} />}
        </div>
      </Modal>

      {/* Disable Tailscale Modal */}
      <Modal
        isOpen={showDisableTsModal}
        title="Disable Tailscale" aria-label="Disable Tailscale"
        onClose={() => !tsLoading && setShowDisableTsModal(false)}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-text-muted">Tailscale Funnel will be stopped. Remote access via Tailscale URL will stop working.</p>
          <div className="flex gap-2">
            <Button onClick={handleDisableTailscale} fullWidth disabled={tsLoading} variant="danger">
              {tsLoading ? "Disabling..." : "Disable"}
            </Button>
            <Button onClick={() => setShowDisableTsModal(false)} variant="ghost" fullWidth disabled={tsLoading}>Cancel</Button>
          </div>
        </div>
      </Modal>

      {/* Confirm Modal */}
      <ConfirmModal
        isOpen={!!confirmState}
        onClose={() => setConfirmState(null)}
        onConfirm={confirmState?.onConfirm}
        title={confirmState?.title || "Confirm"}
        message={confirmState?.message}
        variant="danger"
      />
    </div>
  );
}


APIPageClient.propTypes = {
  machineId: PropTypes.string.isRequired,
};
