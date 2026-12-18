import React, { useState, useRef, useEffect } from "react";
import { Html5Qrcode } from "html5-qrcode";
import {
  QrCode,
  Camera,
  ChevronDown,
  User,
  Settings,
  LogOut,
  CheckCircle2,
  XCircle,
  AlertTriangle,
} from "lucide-react";
import { validateTicket, type TicketValidationData } from "../../services/ticket.service";

const SCANNER_ELEMENT_ID = "qr-reader";

type ScanStatus = "idle" | "scanning" | "validating" | "valid" | "already_used" | "invalid" | "camera_error";

interface TicketValidationDashboardProps {
  onLogout?: () => void;
}

export default function TicketValidationDashboard({ onLogout }: TicketValidationDashboardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [status, setStatus] = useState<ScanStatus>("idle");
  const [ticketData, setTicketData] = useState<TicketValidationData | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isProcessingRef = useRef(false);

  // Clean up camera if component unmounts mid-scan
  useEffect(() => {
    return () => {
      if (scannerRef.current?.isScanning) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const stopScanner = async () => {
    if (scannerRef.current?.isScanning) {
      await scannerRef.current.stop();
      scannerRef.current.clear();
    }
  };

  const handleStartScanning = async () => {
    setMessage(null);
    setTicketData(null);
    setStatus("scanning");
    isProcessingRef.current = false;

    try {
      const scanner = new Html5Qrcode(SCANNER_ELEMENT_ID);
      scannerRef.current = scanner;

      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 450, height: 450 } },
        async (decodedText) => {
          // html5-qrcode can fire this callback again for subsequent frames
          // while stop() is still resolving — ignore re-entrant calls.
          if (isProcessingRef.current) return;
          isProcessingRef.current = true;

          // Found a code — stop camera, then validate against backend
          await stopScanner();
          setStatus("validating");

          try {
            const result = await validateTicket(decodedText);
            console.log("validateTicket result:", result);
            setTicketData(result.data ?? null);
            setMessage(result.message);

            if (result.success && result.isNewlyValidated) {
              setStatus("valid");
            } else if (result.success && !result.isNewlyValidated) {
              // Ticket existed and was already USED before this scan
              setStatus("already_used");
            } else {
              setStatus("invalid");
            }
          } catch (validateErr) {
            console.error("Ticket validation request failed:", validateErr);
            setMessage("Something went wrong while validating. Check your connection and try again.");
            setStatus("invalid");
          }
        },
        () => {
          // Per-frame "no QR found" callback — ignore, this fires constantly
        }
      );
    } catch (err) {
      console.error(err);
      setMessage("Couldn't access the camera. Check permissions and that you're on HTTPS or localhost.");
      setStatus("camera_error");
    }
  };

  const handleScanAgain = () => {
    isProcessingRef.current = false;
    setStatus("idle");
    setTicketData(null);
    setMessage(null);
  };

  const renderResultCard = () => {
    if (status === "valid") {
      return (
        <div className="border-2 border-green-200 rounded-xl bg-green-50 flex flex-col items-center justify-center py-12 px-4 text-center">
          <CheckCircle2 className="w-16 h-16 mb-3 text-green-600" />
          <p className="text-lg font-semibold text-green-700">Valid ticket</p>
          {ticketData && (
            <div className="mt-3 text-sm text-green-700 space-y-0.5">
              <p>Ticket: {ticketData.ticketId}</p>
              <p>Seat: {ticketData.seatNumber}</p>
              <p>Booking: {ticketData.bookingId}</p>
            </div>
          )}
        </div>
      );
    }

    if (status === "already_used") {
      return (
        <div className="border-2 border-amber-200 rounded-xl bg-amber-50 flex flex-col items-center justify-center py-12 px-4 text-center">
          <AlertTriangle className="w-16 h-16 mb-3 text-amber-600" />
          <p className="text-lg font-semibold text-amber-700">Invalid ticket</p>
          <p className="text-sm text-amber-600 mt-1">This ticket has already been used</p>
          {ticketData && (
            <div className="mt-3 text-sm text-amber-700 space-y-0.5">
              <p>Ticket: {ticketData.ticketId}</p>
              <p>Seat: {ticketData.seatNumber}</p>
            </div>
          )}
        </div>
      );
    }

    if (status === "invalid") {
      return (
        <div className="border-2 border-red-200 rounded-xl bg-red-50 flex flex-col items-center justify-center py-12 px-4 text-center">
          <XCircle className="w-16 h-16 mb-3 text-red-600" />
          <p className="text-lg font-semibold text-red-700">Invalid ticket</p>
          <p className="text-sm text-red-500 mt-1">{message}</p>
        </div>
      );
    }

    if (status === "camera_error") {
      return (
        <div className="border-2 border-red-200 rounded-xl bg-red-50 flex flex-col items-center justify-center py-12 px-4 text-center">
          <XCircle className="w-16 h-16 mb-3 text-red-600" />
          <p className="text-lg font-semibold text-red-700">Scan failed</p>
          <p className="text-sm text-red-500 mt-1">{message}</p>
        </div>
      );
    }

    if (status === "validating") {
      return (
        <div className="border-2 border-slate-200 rounded-xl bg-slate-50 flex flex-col items-center justify-center py-12 px-4 text-center">
          <div className="w-10 h-10 border-2 border-[#1b2a4a] border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-base font-semibold text-slate-700">Validating ticket...</p>
        </div>
      );
    }

    return (
      <div className="border-2 border-dashed border-slate-200 rounded-xl bg-slate-50 flex flex-col items-center justify-center py-24 px-4">
        <Camera className="w-20 h-20 mb-4 text-slate-300" />
        <p className="text-base font-semibold text-slate-700">Ready to scan</p>
        <p className="text-sm text-slate-400 mt-1">Click below to start scanning</p>
      </div>
    );
  };

  const isResultState = status === "valid" || status === "already_used" || status === "invalid" || status === "camera_error";

  return (
    <div className="flex min-h-screen w-full bg-slate-100 font-sans">
      {/* Sidebar */}
      <aside className="w-72 bg-[#1b2a4a] text-white flex flex-col">
        <div className="px-6 py-6 border-b border-white/10">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <QrCode className="w-5 h-5" />
            Ticket Validation
          </h1>
          <p className="text-sm text-slate-300 mt-1">Scan and verify tickets</p>
        </div>

        <nav className="flex-1 px-4 py-4 space-y-1">
          <button className="w-full flex items-center gap-3 px-3 py-3 rounded-lg bg-white/5 text-left">
            <span className="w-8 h-8 rounded-md bg-white/10 flex items-center justify-center flex-shrink-0">
              <QrCode className="w-4 h-4" />
            </span>
            <span>
              <p className="text-sm font-medium leading-tight">Scan Ticket</p>
              <p className="text-xs text-slate-400 leading-tight">Validate passenger QR</p>
            </span>
          </button>
        </nav>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col">
        {/* Top navbar */}
        <header className="h-20 bg-white border-b border-slate-200 flex items-center justify-between px-8 relative">
          <div className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-md bg-[#1b2a4a] flex items-center justify-center text-white">
              <QrCode className="w-5 h-5" />
            </span>
            <span className="text-lg font-bold text-[#1b2a4a]">QuickSeat</span>
          </div>

          <div className="relative">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50"
            >
              <span className="w-8 h-8 rounded-full bg-[#1b2a4a] text-white flex items-center justify-center text-sm font-semibold">
                A
              </span>
              <span className="text-left">
                <p className="text-sm font-medium text-slate-800 leading-tight">Amali</p>
                <p className="text-xs text-slate-400 leading-tight">ama@gmail.com</p>
              </span>
              <ChevronDown className="w-4 h-4 text-slate-400" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-white rounded-xl border border-slate-200 shadow-lg overflow-hidden z-10">
                <div className="px-4 py-3 border-b border-slate-100">
                  <p className="text-sm font-semibold text-slate-800">Amali</p>
                  <p className="text-xs text-slate-400 uppercase tracking-wide">Conductor</p>
                </div>
                <button className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50">
                  <User className="w-4 h-4" /> My Profile
                </button>
                <button className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50">
                  <Settings className="w-4 h-4" /> Settings
                </button>
                <button
                  onClick={onLogout}
                  className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-red-500 hover:bg-slate-50"
                >
                  <LogOut className="w-4 h-4" /> Logout
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Page content - QR scanner only */}
        <main className="flex-1 flex items-start justify-center pt-12 px-6">
          <div className="w-full max-w-2xl rounded-2xl overflow-hidden border border-slate-200 bg-white shadow-sm">
            <div className="bg-[#1b2a4a] text-white px-6 py-4 flex items-center gap-2">
              <Camera className="w-5 h-5" />
              <h2 className="font-semibold">Ticket Validation</h2>
            </div>

            <div className="p-6">
              {/* Camera target — html5-qrcode mounts the video feed into this div */}
              <div
                id={SCANNER_ELEMENT_ID}
                className={`rounded-xl overflow-hidden bg-slate-50 border-2 ${
                  status === "scanning" ? "border-[#1b2a4a]" : "border-dashed border-slate-200"
                }`}
                style={{ minHeight: status === "scanning" ? "520px" : "0" }}
              />

              {status !== "scanning" && renderResultCard()}

              {status === "idle" || status === "camera_error" ? (
                <button
                  onClick={handleStartScanning}
                  className="w-full mt-6 py-3 rounded-lg bg-[#1b2a4a] text-white font-medium hover:bg-[#15213a] transition"
                >
                  Start Scanning
                </button>
              ) : isResultState ? (
                <button
                  onClick={handleScanAgain}
                  className="w-full mt-6 py-3 rounded-lg bg-[#1b2a4a] text-white font-medium hover:bg-[#15213a] transition"
                >
                  Scan another ticket
                </button>
              ) : status === "scanning" ? (
                <button
                  onClick={async () => {
                    await stopScanner();
                    setStatus("idle");
                  }}
                  className="w-full mt-6 py-3 rounded-lg border border-slate-300 text-slate-700 font-medium hover:bg-slate-50 transition"
                >
                  Cancel scanning
                </button>
              ) : null}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}