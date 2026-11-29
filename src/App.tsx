import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AerisSidebar } from './components/AerisSidebar';
import { AerisMobileTopBar, AerisMobileBottomBar } from './components/AerisMobileNav';
import { AerisHeaderBar } from './components/AerisHeaderBar';
import { AerisHeroBanner } from './components/AerisHeroBanner';
import { AerisSensorReadingCard } from './components/AerisSensorReadingCard';
import { AerisReadingChartCard } from './components/AerisReadingChartCard';
import { AerisWarningThresholdCard } from './components/AerisWarningThresholdCard';
import { AerisHardwareStatusCard } from './components/AerisHardwareStatusCard';
import { AerisDeviceStatusCard } from './components/AerisDeviceStatusCard';
import { AerisRecentEventsCard } from './components/AerisRecentEventsCard';
import { AerisAlertStatusCard } from './components/AerisAlertStatusCard';
import { AerisQuickInfoCard } from './components/AerisQuickInfoCard';
import { AerisNotificationModal } from './components/AerisNotificationModal';
import { AerisEmergencyAlarmModal } from './components/AerisEmergencyAlarmModal';
import { AerisLiveDataView } from './components/AerisLiveDataView';
import { AerisHistoryView } from './components/AerisHistoryView';
import { AerisAnalyticsView } from './components/AerisAnalyticsView';
import { AerisSettingsView } from './components/AerisSettingsView';
import { AerisMultiSensorCard } from './components/AerisMultiSensorCard';
import { AerisAIAnalysisView } from './components/AerisAIAnalysisView';
import { AerisPPMEstimationCard } from './components/AerisPPMEstimationCard';
import { AerisRateOfClimbCard } from './components/AerisRateOfClimbCard';
import { AerisDataExportCard } from './components/AerisDataExportCard';
import { EndpointSettingsModal } from './components/EndpointSettingsModal';
import { AerisConnectionModal } from './components/AerisConnectionModal';

import {
  BoardType,
  ESPTelemetry,
  ConnectionStatus,
  ConnectionMode,
  ReadingHistoryPoint,
  InferredHardwareState,
  SensorNode,
  OllamaReport,
} from './types';
import { BOARD_PROFILES, DEFAULT_ESP32_CONFIG } from './constants';
import {
  fetchEspTelemetry,
  deriveHardwareStates,
  simulator,
} from './services/espClient';
import { fetchCloudCurrent } from './services/cloudClient';
import { alertService } from './services/audioAlert';
import { webSerialClient } from './services/webSerialClient';
import { webBluetoothClient } from './services/webBluetoothClient';
import { ollamaService } from './services/ollamaClient';

export const App: React.FC = () => {
  // Navigation & View State ('dashboard' | 'live' | 'history' | 'analytics' | 'settings')
  const [currentTab, setCurrentTab] = useState<string>('dashboard');
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState<boolean>(false);
  const [isConnectionModalOpen, setIsConnectionModalOpen] = useState<boolean>(false);
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState<boolean>(false);
  const [isAlarmPopupDismissed, setIsAlarmPopupDismissed] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [sessionStartTime] = useState<number>(Date.now());

  // Target Hardware & Connectivity State
  const [boardType, setBoardType] = useState<BoardType>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('aeris_board_type');
      if (saved === 'stm32c031c6' || saved === 'esp32') return saved;
    }
    return 'esp32';
  });
  const [portLabel, setPortLabel] = useState<string>('USB Serial (115200)');
  const [mode, setMode] = useState<ConnectionMode>('simulation');
  const boardProfile = BOARD_PROFILES[boardType];
  const [directEndpoint, setDirectEndpoint] = useState<string>(DEFAULT_ESP32_CONFIG.endpoint);
  const [cloudEndpoint, setCloudEndpoint] = useState<string>(
    typeof window !== 'undefined' && window.location.origin.includes('vercel.app')
      ? window.location.origin
      : 'https://gasdetection.vercel.app'
  );
  const [deviceId, setDeviceId] = useState<string>('AERIS-01');
  const [pollIntervalMs, setPollIntervalMs] = useState<number>(DEFAULT_ESP32_CONFIG.pollIntervalMs);

  // Exact Screenshot Replica Preset Mode
  const [demoPreset, setDemoPreset] = useState<'screenshot_normal' | 'screenshot_alert' | 'dynamic'>('screenshot_normal');

  // Dynamic Live Uptime (Initialized at 2h 14m 36s = 8076s from screenshot)
  const [uptimeSeconds, setUptimeSeconds] = useState<number>(8076);

  useEffect(() => {
    const timer = setInterval(() => {
      setUptimeSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Telemetry State (calibrated to 1800 trip / 1600 clear for MQ-2 baseline ~600-800)
  const [telemetry, setTelemetry] = useState<ESPTelemetry>({
    adc: 780,
    threshold: 1800,
    thresholdLow: 1600,
    alarm: false,
    ready: true,
  });
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connected');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(new Date());
  const [lastSerialLine, setLastSerialLine] = useState<string>('');
  const [bluetoothDeviceName, setBluetoothDeviceName] = useState<string>('ESP32-AERIS-GAS');
  const [history, setHistory] = useState<ReadingHistoryPoint[]>([
    { id: '1', timestamp: Date.now() - 1800000, timeLabel: '10:00', adc: 710, threshold: 1800 },
    { id: '2', timestamp: Date.now() - 1500000, timeLabel: '10:05', adc: 725, threshold: 1800 },
    { id: '3', timestamp: Date.now() - 1200000, timeLabel: '10:10', adc: 735, threshold: 1800 },
    { id: '4', timestamp: Date.now() - 900000, timeLabel: '10:15', adc: 730, threshold: 1800 },
    { id: '5', timestamp: Date.now() - 600000, timeLabel: '10:20', adc: 718, threshold: 1800 },
    { id: '6', timestamp: Date.now() - 300000, timeLabel: '10:25', adc: 722, threshold: 1800 },
    { id: '7', timestamp: Date.now(), timeLabel: '10:30', adc: 720, threshold: 1800 },
  ]);

  // Track if real live hardware data has arrived to clear placeholder demo points
  const hasLiveTelemetryRef = useRef<boolean>(false);

  // Multi-Sensor & Ollama AI State
  const [selectedSensorId, setSelectedSensorId] = useState<string>('all');
  const [ollamaReport, setOllamaReport] = useState<OllamaReport | null>(null);
  const [reportHistory, setReportHistory] = useState<OllamaReport[]>([]);
  const [isAnalyzingWithOllama, setIsAnalyzingWithOllama] = useState<boolean>(false);
  const [isOllamaOnline, setIsOllamaOnline] = useState<boolean>(false);

  // Check Ollama daemon health on mount & periodically
  useEffect(() => {
    let mounted = true;
    const check = async () => {
      try {
        const health = await ollamaService.checkHealth();
        if (mounted) setIsOllamaOnline(health.online);
      } catch {
        if (mounted) setIsOllamaOnline(false);
      }
    };
    check();
    const interval = setInterval(check, 12000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  const isPollingRef = useRef<boolean>(false);
  const consecutiveErrorsRef = useRef<number>(0);

  // Derive hardware state
  const hardwareState: InferredHardwareState = deriveHardwareStates(
    telemetry,
    connectionStatus === 'connected',
    boardType
  );

  const isAlarm = telemetry.alarm;

  // Active Sensor Node (Single MQ-2 Sensor on GPIO 34)
  const currentSensors: SensorNode[] =
    telemetry.sensors && telemetry.sensors.length > 0
      ? telemetry.sensors
      : [
          {
            id: 's1',
            name: 'MQ-2 Gas Sensor',
            location: 'Primary Monitoring Zone (GPIO 34)',
            pin: 34,
            adc: telemetry.adc,
            pinVoltage: telemetry.pinVoltage ?? Number(((telemetry.adc / 4095) * 3.3).toFixed(2)),
            sensorVoltage:
              telemetry.sensorVoltage ??
              Number((((telemetry.adc / 4095) * 3.3) / 0.625).toFixed(2)),
            threshold: telemetry.threshold,
            alarm: telemetry.adc >= telemetry.threshold,
            status:
              telemetry.adc >= telemetry.threshold
                ? 'critical'
                : telemetry.adc > telemetry.threshold - 400
                ? 'warning'
                : 'normal',
          },
        ];

  // Run Ollama AI Report Generation
  const handleRunOllamaAnalysis = async (
    model?: string,
    customPromptNote?: string,
    ventilationStatus?: string
  ) => {
    setIsAnalyzingWithOllama(true);
    try {
      const rep = await ollamaService.generateReport({
        sensors: currentSensors,
        history,
        threshold: telemetry.threshold,
        model,
        customPromptNote,
        ventilationStatus,
      });
      setOllamaReport(rep);
      setReportHistory((prev) => [rep, ...prev.slice(0, 9)]);
    } catch (err) {
      console.error('Failed to run Ollama analysis:', err);
    } finally {
      setIsAnalyzingWithOllama(false);
    }
  };

  // Dynamically calculate live min, avg, max based on current reading and session history
  const validAdcs = history
    .map((h) => h.adc)
    .filter((v) => v > 50)
    .concat(telemetry.adc > 50 ? [telemetry.adc] : []);
  const allSessionAdcs = validAdcs.length > 0 ? validAdcs : [telemetry.adc];
  const minToday = Math.min(...allSessionAdcs);
  const maxToday = Math.max(...allSessionAdcs);
  const avgToday = Math.round(
    allSessionAdcs.reduce((acc, v) => acc + v, 0) / allSessionAdcs.length
  );

  // Append history
  const appendHistory = useCallback(
    (point: { adc: number; adc2?: number; threshold: number }) => {
      const now = new Date();
      const timeLabel = now.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });

      const newPoint: ReadingHistoryPoint = {
        id: `${Date.now()}-${Math.random()}`,
        timestamp: Date.now(),
        timeLabel,
        adc: point.adc,
        adc2: point.adc2,
        threshold: point.threshold,
      };

      setHistory((prev) => {
        const next = [...prev, newPoint];
        if (next.length > 50) return next.slice(next.length - 50);
        return next;
      });
    },
    []
  );

  // Poll executor
  const performPoll = useCallback(async () => {
    if (isPollingRef.current) return;
    if (mode === 'usb_serial' || mode === 'bluetooth') return;
    isPollingRef.current = true;

    try {
      if (mode === 'simulation') {
        if (demoPreset === 'screenshot_normal') {
          setTelemetry((prev) => ({
            ...prev,
            adc: 720,
            alarm: 720 >= prev.threshold,
            fan: 720 >= prev.threshold,
            ready: true,
          }));
          setConnectionStatus('connected');
          setLastUpdatedAt(new Date());
        } else if (demoPreset === 'screenshot_alert') {
          setTelemetry((prev) => ({
            ...prev,
            adc: 2350,
            alarm: 2350 >= prev.threshold,
            fan: 2350 >= prev.threshold,
            ready: true,
          }));
          setConnectionStatus('connected');
          setLastUpdatedAt(new Date());
        } else {
          // Dynamic simulation
          const data = simulator.getTelemetry();
          setTelemetry(data);
          setConnectionStatus('connected');
          setLastUpdatedAt(new Date());
          const adc2 = data.sensors?.[1]?.adc ?? data.sensor2?.adc;
          appendHistory({ adc: data.adc, adc2, threshold: data.threshold });
        }
      } else if (mode === 'direct_ap') {
        // Physical ESP32 /api
        const data = await fetchEspTelemetry(directEndpoint, 2000);
        setTelemetry(data);
        setConnectionStatus('connected');
        consecutiveErrorsRef.current = 0;
        setLastUpdatedAt(new Date());
        const adc2 = data.sensors?.[1]?.adc ?? data.sensor2?.adc;
        appendHistory({ adc: data.adc, adc2, threshold: data.threshold });
      } else {
        // Cloud API
        const data = await fetchCloudCurrent(cloudEndpoint, deviceId, 2500);
        setTelemetry(data);
        setConnectionStatus(data.deviceOnline ? 'connected' : 'connecting');
        consecutiveErrorsRef.current = 0;
        setLastUpdatedAt(new Date());
        const adc2 = data.sensors?.[1]?.adc ?? data.sensor2?.adc;
        appendHistory({ adc: data.adc, adc2, threshold: data.threshold });
      }
    } catch {
      if (mode !== 'simulation') {
        consecutiveErrorsRef.current += 1;
        if (consecutiveErrorsRef.current >= 3) {
          setConnectionStatus('offline');
        }
      }
    } finally {
      isPollingRef.current = false;
    }
  }, [mode, demoPreset, directEndpoint, cloudEndpoint, deviceId, appendHistory]);

  // Polling loop
  useEffect(() => {
    performPoll();
    const interval = setInterval(performPoll, pollIntervalMs);
    return () => clearInterval(interval);
  }, [performPoll, pollIntervalMs]);

  // Handle Alarm transitions: Show pop-up modal & trigger browser notification
  const prevAlarmRef = useRef<boolean>(false);
  useEffect(() => {
    if (telemetry.alarm && !prevAlarmRef.current) {
      setIsAlarmPopupDismissed(false);
      alertService.triggerBrowserNotification(
        '⚠️ GAS LEAKAGE DETECTED!',
        `Gas reading (${telemetry.adc} ADC) has exceeded safety threshold of ${telemetry.threshold} ADC.`
      );
    }
    prevAlarmRef.current = telemetry.alarm;
  }, [telemetry.alarm, telemetry.adc, telemetry.threshold]);

  // Flashing Browser Tab Title during Alarm
  useEffect(() => {
    const defaultTitle = `AERIS · ${boardProfile.shortName} Gas Monitor`;
    if (!telemetry.alarm) {
      document.title = defaultTitle;
      return;
    }
    let flag = false;
    const titleInterval = setInterval(() => {
      document.title = flag
        ? `🚨 [ALARM: ${telemetry.adc} ADC] Gas Leak!`
        : `⚠️ HAZARD: Threshold Exceeded`;
      flag = !flag;
    }, 700);
    return () => {
      clearInterval(titleInterval);
      document.title = defaultTitle;
    };
  }, [telemetry.alarm, telemetry.adc, boardProfile.shortName]);

  // Audio Alerts: Loud siren loop when alarm active and not muted
  useEffect(() => {
    if (telemetry.alarm && connectionStatus === 'connected' && !isMuted) {
      alertService.startAlarmLoop();
    } else {
      alertService.stopAlarm();
    }
    return () => {
      alertService.stopAlarm();
    };
  }, [telemetry.alarm, connectionStatus, isMuted]);

  // Interactive Threshold Change
  const handleUpdateThreshold = (newThresh: number) => {
    webSerialClient.setThreshold(newThresh);
    setTelemetry((prev) => {
      const isNowAlarm = prev.adc >= newThresh;
      return {
        ...prev,
        threshold: newThresh,
        thresholdLow: Math.max(100, newThresh - 150),
        alarm: isNowAlarm,
      };
    });
  };

  // Switch Target Board Profile (ESP32 vs STM32C031C6TC)
  const handleBoardChange = (newBoard: BoardType) => {
    setBoardType(newBoard);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('aeris_board_type', newBoard);
    }
    if (!BOARD_PROFILES[newBoard].hasWifi && (mode === 'cloud' || mode === 'direct_ap')) {
      setMode('simulation');
    }
  };

  // Switch screenshot presets
  const handleSetPreset = (preset: 'screenshot_normal' | 'screenshot_alert' | 'dynamic') => {
    setDemoPreset(preset);
    if (preset === 'screenshot_normal') {
      setMode('simulation');
      setTelemetry({
        adc: 720,
        threshold: 1800,
        thresholdLow: 1500,
        alarm: false,
        fan: false,
        ready: true,
      });
      setHistory([
        { id: '1', timestamp: Date.now() - 1800000, timeLabel: '10:00', adc: 710, threshold: 1800 },
        { id: '2', timestamp: Date.now() - 1500000, timeLabel: '10:05', adc: 725, threshold: 1800 },
        { id: '3', timestamp: Date.now() - 1200000, timeLabel: '10:10', adc: 735, threshold: 1800 },
        { id: '4', timestamp: Date.now() - 900000, timeLabel: '10:15', adc: 730, threshold: 1800 },
        { id: '5', timestamp: Date.now() - 600000, timeLabel: '10:20', adc: 718, threshold: 1800 },
        { id: '6', timestamp: Date.now() - 300000, timeLabel: '10:25', adc: 722, threshold: 1800 },
        { id: '7', timestamp: Date.now(), timeLabel: '10:30', adc: 720, threshold: 1800 },
      ]);
    } else if (preset === 'screenshot_alert') {
      setMode('simulation');
      setTelemetry({
        adc: 2350,
        threshold: 1800,
        thresholdLow: 1500,
        alarm: true,
        fan: true,
        ready: true,
      });
      setHistory([
        { id: '1', timestamp: Date.now() - 1800000, timeLabel: '10:00', adc: 740, threshold: 1800 },
        { id: '2', timestamp: Date.now() - 1500000, timeLabel: '10:05', adc: 980, threshold: 1800 },
        { id: '3', timestamp: Date.now() - 1200000, timeLabel: '10:10', adc: 1320, threshold: 1800 },
        { id: '4', timestamp: Date.now() - 900000, timeLabel: '10:15', adc: 1690, threshold: 1800 },
        { id: '5', timestamp: Date.now() - 600000, timeLabel: '10:20', adc: 2040, threshold: 1800 },
        { id: '6', timestamp: Date.now() - 300000, timeLabel: '10:25', adc: 2290, threshold: 1800 },
        { id: '7', timestamp: Date.now(), timeLabel: '10:30', adc: 2350, threshold: 1800 },
      ]);
    }
  };

  // Instant Trip Spike
  const handleTriggerGasSpike = () => {
    handleSetPreset('screenshot_alert');
  };

  // Instant Restore Safe
  const handleRestoreSafe = () => {
    handleSetPreset('screenshot_normal');
  };

  // Connect via Web Serial directly over USB (ESP32 or STM32 ST-Link/USB-TTL)
  const handleConnectUsbSerial = async () => {
    try {
      const portMeta = await webSerialClient.connect(
        (data) => {
          if (!hasLiveTelemetryRef.current) {
            hasLiveTelemetryRef.current = true;
            // Clear placeholder demo points so session statistics reflect purely real hardware data
            setHistory([]);
          }
          if (data.board) {
            setBoardType((prev) => (prev !== data.board ? data.board! : prev));
          }
          webSerialClient.setThreshold(data.threshold);
          setTelemetry(data);
          setConnectionStatus('connected');
          setLastUpdatedAt(new Date());
          const s2Adc = data.sensors?.[1]?.adc ?? data.sensor2?.adc;
          appendHistory({ adc: data.adc, adc2: s2Adc, threshold: data.threshold });
        },
        (connected) => {
          setConnectionStatus(connected ? 'connected' : 'offline');
        },
        telemetry.threshold,
        (raw) => {
          setLastSerialLine(raw);
        }
      );
      setPortLabel(portMeta.label);
      if (portMeta.isStm32Likely) {
        handleBoardChange('stm32c031c6');
      }
      setMode('usb_serial');
      setDemoPreset('dynamic');
    } catch (err) {
      console.warn('USB Serial connection cancelled or failed:', err);
    }
  };

  // Connect via Web Bluetooth (BLE) wirelessly without USB cable
  const handleConnectBluetooth = async () => {
    try {
      webBluetoothClient.setThreshold(telemetry.threshold);
      webBluetoothClient.onTelemetry((data) => {
        if (!hasLiveTelemetryRef.current) {
          hasLiveTelemetryRef.current = true;
          setHistory([]);
        }
        setTelemetry(data);
        setConnectionStatus('connected');
        setLastUpdatedAt(new Date());
        const s2Adc = data.sensors?.[1]?.adc ?? data.sensor2?.adc;
        appendHistory({ adc: data.adc, adc2: s2Adc, threshold: data.threshold });
      });
      webBluetoothClient.onStatusChange((connected, devName) => {
        setConnectionStatus(connected ? 'connected' : 'offline');
        if (devName) setBluetoothDeviceName(devName);
      });
      webBluetoothClient.onRawLine((raw) => {
        setLastSerialLine(raw);
      });

      await webBluetoothClient.connect();
      setMode('bluetooth');
      setDemoPreset('dynamic');
    } catch (err) {
      console.warn('Web Bluetooth connection cancelled or failed:', err);
    }
  };

  // Save from Settings view / modal
  const handleSaveConfig = (
    newMode: ConnectionMode,
    newDirect: string,
    newCloud: string,
    newDevice: string,
    newInterval: number
  ) => {
    const safeMode =
      !boardProfile.hasWifi && (newMode === 'cloud' || newMode === 'direct_ap')
        ? 'simulation'
        : newMode;
    setMode(safeMode);
    setDirectEndpoint(newDirect);
    setCloudEndpoint(newCloud);
    setDeviceId(newDevice);
    setPollIntervalMs(newInterval);
    if (safeMode !== 'simulation') {
      setDemoPreset('dynamic');
    }
  };

  return (
    <div className="min-h-screen bg-aeris-bg text-[#1A1D20] font-sans flex flex-col lg:flex-row antialiased selection:bg-[#EAE4D9]">
      {/* 1. Desktop Left Sidebar */}
      <AerisSidebar
        currentTab={currentTab}
        onTabChange={(tab) => setCurrentTab(tab)}
        connectionStatus={connectionStatus}
        boardType={boardType}
        mode={mode}
        deviceId={deviceId}
        deviceIp="192.168.1.85"
        onOpenDeviceInfo={() => setIsConnectionModalOpen(true)}
        demoPreset={demoPreset}
        onSetPreset={handleSetPreset}
        isMuted={isMuted}
        onToggleMute={() => setIsMuted(!isMuted)}
      />

      {/* 2. Main Content Body - Desktop & Mobile Adaptive */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-10">
        {/* Mobile Top Navigation */}
        <AerisMobileTopBar
          currentTab={currentTab}
          onTabChange={setCurrentTab}
          isMuted={isMuted}
          onToggleMute={() => setIsMuted(!isMuted)}
        />

        {/* Dynamic View Rendering based on currentTab */}
        <main className="w-full max-w-[1520px] mx-auto px-5 sm:px-8 lg:px-10 xl:px-12 py-5 lg:py-8 flex-1">
          {/* TAB 1: DASHBOARD (Exact Replica of Reference Design) */}
          {currentTab === 'dashboard' && (
            <div className="space-y-6">
              {/* Header Bar */}
              <AerisHeaderBar
                connectionStatus={connectionStatus}
                boardType={boardType}
                portLabel={portLabel}
                mode={mode}
                isCloudOnline={Boolean(telemetry.deviceOnline)}
                isMuted={isMuted}
                onToggleMute={() => setIsMuted(!isMuted)}
                onOpenSettings={() => setIsSettingsModalOpen(true)}
                onOpenConnectionModal={() => setIsConnectionModalOpen(true)}
                onOpenNotifications={() => setIsNotificationModalOpen(true)}
                onConnectUsb={handleConnectUsbSerial}
                onConnectBluetooth={handleConnectBluetooth}
                bluetoothDeviceName={bluetoothDeviceName}
                onSelectMode={(newMode) => {
                  if (!boardProfile.hasWifi && (newMode === 'cloud' || newMode === 'direct_ap')) {
                    setIsConnectionModalOpen(true);
                    return;
                  }
                  setMode(newMode);
                  if (newMode !== 'simulation') {
                    setDemoPreset('dynamic');
                  }
                }}
                onOpenAIAnalysis={() => setCurrentTab('ai_analysis')}
                isOllamaOnline={isOllamaOnline}
                unreadAlertsCount={isAlarm ? 2 : 1}
              />

              {/* Wi-Fi Cloud Live Stream Banner */}
              {mode === 'cloud' && boardProfile.hasWifi && (
                <div className="w-full bg-[#1A1D20] text-[#EDE9E1] px-4 py-2.5 rounded-2xl flex items-center justify-between text-xs font-mono shadow-sm animate-fade-in border border-[#2D3136]">
                  <div className="flex items-center space-x-2.5 truncate">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        telemetry.deviceOnline
                          ? 'bg-[#4E8168] animate-pulse'
                          : 'bg-[#E5A038] animate-pulse'
                      }`}
                    />
                    <span className="text-[#8E9399] uppercase font-bold text-[10px] tracking-wider shrink-0">
                      Wi-Fi Cloud Sync:
                    </span>
                    <span className="truncate text-white font-semibold">
                      {telemetry.deviceOnline
                        ? `Streaming live from ${boardProfile.shortName} (${deviceId}) · ADC: ${telemetry.adc} · Threshold: ${telemetry.threshold}`
                        : `Listening at ${cloudEndpoint.replace(/\/+$/, '')}/api/telemetry · Waiting for ${boardProfile.shortName} packets...`}
                    </span>
                  </div>
                  <div className="flex items-center space-x-2 shrink-0 pl-3">
                    <span
                      className={`text-[10px] font-extrabold uppercase tracking-wider ${
                        telemetry.deviceOnline ? 'text-[#4E8168]' : 'text-[#E5A038]'
                      }`}
                    >
                      {telemetry.deviceOnline ? 'Cloud Stream Active' : `Waiting for ${boardProfile.shortName}`}
                    </span>
                    <button
                      onClick={() => setIsConnectionModalOpen(true)}
                      className="px-2.5 py-1 rounded-lg bg-[#2D3136] hover:bg-[#3E434B] text-white text-[10px] font-sans font-bold transition-colors cursor-pointer"
                    >
                      Wi-Fi Guide
                    </button>
                  </div>
                </div>
              )}

              {/* USB Live Stream Banner (Displays raw serial data as it changes) */}
              {mode === 'usb_serial' && (
                <div className="w-full bg-[#1A1D20] text-[#EDE9E1] px-4 py-2.5 rounded-2xl flex items-center justify-between text-xs font-mono shadow-sm animate-fade-in border border-[#2D3136]">
                  <div className="flex items-center space-x-2.5 truncate">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#4E8168] animate-pulse shrink-0" />
                    <span className="text-[#8E9399] uppercase font-bold text-[10px] tracking-wider shrink-0">
                      {portLabel}:
                    </span>
                    <span className="truncate text-white font-semibold">
                      {lastSerialLine || `Streaming live data from ${boardProfile.shortName}...`}
                    </span>
                  </div>
                  <span className="text-[10px] text-[#4E8168] font-extrabold uppercase tracking-wider shrink-0 pl-3">
                    Active 115200 Baud
                  </span>
                </div>
              )}

              {/* Bluetooth BLE Live Stream Banner */}
              {mode === 'bluetooth' && (
                <div className="w-full bg-[#1A1D20] text-[#EDE9E1] px-4 py-2.5 rounded-2xl flex items-center justify-between text-xs font-mono shadow-sm animate-fade-in border border-[#2D3136]">
                  <div className="flex items-center space-x-2.5 truncate">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse shrink-0" />
                    <span className="text-[#8E9399] uppercase font-bold text-[10px] tracking-wider shrink-0">
                      BLE ({bluetoothDeviceName}):
                    </span>
                    <span className="truncate text-white font-semibold">
                      {lastSerialLine || `Receiving wireless BLE packets from ${boardProfile.shortName}...`}
                    </span>
                  </div>
                  <span className="text-[10px] text-blue-400 font-extrabold uppercase tracking-wider shrink-0 pl-3">
                    Web Bluetooth Active
                  </span>
                </div>
              )}

              {/* ROW 1: Hero Banner (8 cols) + Sensor Reading Arc Gauge (4 cols) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                <div className="lg:col-span-8 flex flex-col">
                  <AerisHeroBanner
                    isAlarm={isAlarm}
                    boardType={boardType}
                    lastUpdatedText={lastUpdatedAt ? 'Just now' : 'Connecting...'}
                  />
                </div>
                <div className="lg:col-span-4 flex flex-col">
                  <AerisSensorReadingCard
                    adc={telemetry.adc}
                    maxAdc={4095}
                    threshold={telemetry.threshold}
                    isAlarm={isAlarm}
                    minToday={minToday}
                    avgToday={avgToday}
                    maxToday={maxToday}
                  />
                </div>
              </div>

              {/* MULTI-LOCATION SENSORS: 2x MQ-2 Sensors (Kitchen vs Living Room) */}
              <AerisMultiSensorCard
                sensors={currentSensors}
                selectedSensorId={selectedSensorId}
                onSelectSensor={setSelectedSensorId}
                threshold={telemetry.threshold}
                fanActive={telemetry.fan ?? isAlarm}
                fanMode={telemetry.fanMode ?? 0}
                onTriggerSpike={() => simulator.triggerGasSpike(8000)}
              />

              {/* ADVANCED: PPM Estimation + Predictive Early Warning */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <AerisPPMEstimationCard
                  adc={telemetry.adc}
                  baseline={currentSensors[0]?.baseline ?? 650}
                  threshold={telemetry.threshold}
                  isAlarm={isAlarm}
                />
                <AerisRateOfClimbCard
                  history={history}
                  threshold={telemetry.threshold}
                  currentAdc={telemetry.adc}
                  baseline={currentSensors[0]?.baseline ?? 650}
                />
              </div>

              {/* ADVANCED: Session Analytics & Data Export */}
              <AerisDataExportCard
                history={history}
                sensors={currentSensors}
                threshold={telemetry.threshold}
                currentAdc={telemetry.adc}
                baseline={currentSensors[0]?.baseline ?? 650}
                sessionStartTime={sessionStartTime}
              />

              {/* ROW 2: Gas Reading Over Time (5 cols) + [Warning Threshold + Hardware Status] (3 cols) + Device Status (4 cols) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {/* 1. Gas Reading Over Time Area Chart */}
                <div className="lg:col-span-5 flex flex-col">
                  <AerisReadingChartCard
                    history={history}
                    threshold={telemetry.threshold}
                    isAlarm={isAlarm}
                  />
                </div>

                {/* 2. Middle Stacked Cards: Warning Threshold & Hardware Status */}
                <div className="lg:col-span-3 flex flex-col justify-between gap-6">
                  <AerisWarningThresholdCard
                    threshold={telemetry.threshold}
                    onThresholdChange={handleUpdateThreshold}
                    isAlarm={isAlarm}
                  />
                  <AerisHardwareStatusCard
                    hardwareState={hardwareState}
                    isOnline={connectionStatus === 'connected'}
                    onTestBuzzer={() => {
                      alertService.playBeep();
                      webSerialClient.testBuzzer();
                    }}
                    onTestRedLed={() => {}}
                    onTestGreenLed={() => {}}
                  />
                </div>

                {/* 3. Device Status 9-Row Telemetry Card */}
                <div className="lg:col-span-4 flex flex-col">
                  <AerisDeviceStatusCard
                    connectionStatus={connectionStatus}
                    boardType={boardType}
                    mode={mode}
                    portLabel={portLabel}
                    uptimeSeconds={uptimeSeconds}
                    rssi={-48}
                    onOpenSettings={() => setIsSettingsModalOpen(true)}
                  />
                </div>
              </div>

              {/* ROW 3: Recent Events Table (5 cols) + Alert Status (3 cols) + Quick Info (4 cols) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {/* 1. Recent Events Table */}
                <div className="lg:col-span-5 flex flex-col">
                  <AerisRecentEventsCard
                    onViewAll={() => setCurrentTab('history')}
                    currentReading={{
                      adc: telemetry.adc,
                      threshold: telemetry.threshold,
                      alarm: isAlarm,
                    }}
                  />
                </div>

                {/* 2. Alert Status Box */}
                <div className="lg:col-span-3 flex flex-col">
                  <AerisAlertStatusCard
                    isAlarm={isAlarm}
                    threshold={telemetry.threshold}
                    currentAdc={telemetry.adc}
                    onSimulateAlarm={handleTriggerGasSpike}
                    onClearAlarm={handleRestoreSafe}
                  />
                </div>

                {/* 3. Quick Info Notice & Terracotta Link Banner */}
                <div className="lg:col-span-4 flex flex-col">
                  <AerisQuickInfoCard
                    boardType={boardType}
                    onLearnMore={() => setIsConnectionModalOpen(true)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LIVE DATA VIEW */}
          {currentTab === 'live' && (
            <AerisLiveDataView
              telemetry={telemetry}
              connectionStatus={connectionStatus}
              boardType={boardType}
              history={history}
              onTriggerGasSpike={handleTriggerGasSpike}
              onRestoreSafe={handleRestoreSafe}
              onUpdateThreshold={handleUpdateThreshold}
            />
          )}

          {/* TAB: OLLAMA AI INTELLIGENCE & SAFETY REPORT */}
          {currentTab === 'ai_analysis' && (
            <AerisAIAnalysisView
              sensors={currentSensors}
              history={history}
              threshold={telemetry.threshold}
              latestReport={ollamaReport}
              reportHistory={reportHistory}
              isAnalyzing={isAnalyzingWithOllama}
              onRunAnalysis={handleRunOllamaAnalysis}
              onTriggerSpike={() => simulator.triggerGasSpike(8000)}
            />
          )}

          {/* TAB 3: HISTORY VIEW */}
          {currentTab === 'history' && (
            <AerisHistoryView
              history={history}
              threshold={telemetry.threshold}
              onClearHistory={() => setHistory([])}
              onAddSample={() =>
                appendHistory({
                  adc: telemetry.adc,
                  threshold: telemetry.threshold,
                })
              }
            />
          )}

          {/* TAB 4: ANALYTICS VIEW */}
          {currentTab === 'analytics' && (
            <AerisAnalyticsView
              currentAdc={telemetry.adc}
              threshold={telemetry.threshold}
            />
          )}

          {/* TAB 5: SETTINGS VIEW */}
          {currentTab === 'settings' && (
            <AerisSettingsView
              mode={mode}
              boardType={boardType}
              directEndpoint={directEndpoint}
              cloudEndpoint={cloudEndpoint}
              deviceId={deviceId}
              pollIntervalMs={pollIntervalMs}
              isMuted={isMuted}
              threshold={telemetry.threshold}
              onChangeBoard={handleBoardChange}
              onConnectUsb={handleConnectUsbSerial}
              onSaveConfig={handleSaveConfig}
              onToggleMute={() => setIsMuted(!isMuted)}
              onUpdateThreshold={handleUpdateThreshold}
            />
          )}
        </main>
      </div>

      {/* 3. Mobile Docked Bottom Bar (Home, History, Settings) */}
      <AerisMobileBottomBar
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        onOpenSettings={() => setCurrentTab('settings')}
      />

      {/* 4. Hardware Connection Hub Modal (ESP32 & STM32C031C6TC) */}
      <AerisConnectionModal
        isOpen={isConnectionModalOpen}
        onClose={() => setIsConnectionModalOpen(false)}
        mode={mode}
        boardType={boardType}
        portLabel={portLabel}
        connectionStatus={connectionStatus}
        telemetry={telemetry}
        cloudEndpoint={cloudEndpoint}
        deviceId={deviceId}
        onChangeBoard={handleBoardChange}
        onSelectMode={(newMode) => {
          if (!boardProfile.hasWifi && (newMode === 'cloud' || newMode === 'direct_ap')) {
            return;
          }
          setMode(newMode);
          if (newMode !== 'simulation') setDemoPreset('dynamic');
        }}
        onConnectUsb={handleConnectUsbSerial}
        onConnectBluetooth={handleConnectBluetooth}
        onSaveCloudConfig={(newEndpoint, newDeviceId) => {
          setCloudEndpoint(newEndpoint);
          setDeviceId(newDeviceId);
        }}
      />

      {/* 5. Connectivity & Architecture Modal (Advanced Settings) */}
      <EndpointSettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        mode={mode}
        boardType={boardType}
        directEndpoint={directEndpoint}
        cloudEndpoint={cloudEndpoint}
        deviceId={deviceId}
        pollIntervalMs={pollIntervalMs}
        onSaveConfig={handleSaveConfig}
      />

      {/* 5. Notification Center Modal */}
      <AerisNotificationModal
        isOpen={isNotificationModalOpen}
        onClose={() => setIsNotificationModalOpen(false)}
        isAlarm={isAlarm}
        boardType={boardType}
      />

      {/* 6. Emergency Gas Leak Pop-up Modal */}
      <AerisEmergencyAlarmModal
        isOpen={isAlarm && !isAlarmPopupDismissed}
        adc={telemetry.adc}
        threshold={telemetry.threshold}
        boardType={boardType}
        isMuted={isMuted}
        onToggleMute={() => setIsMuted(!isMuted)}
        onDismiss={() => setIsAlarmPopupDismissed(true)}
      />
    </div>
  );
};

export default App;
