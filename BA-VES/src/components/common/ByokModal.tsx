import { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Loader2, Sparkles, X, XCircle } from "lucide-react";
import { aiService } from "../../services/aiService";
import { Button } from "../ui/Button";

interface ByokModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ByokModal({ isOpen, onClose }: ByokModalProps) {
  const provider = "Gemini" as const;
  const model = "gemini-3.5-flash-lite";
  const [apiKey, setApiKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      const saved = aiService.getSavedConfig();
      if (saved) {
        setApiKey(saved.apiKey);
      }
      setTestResult(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleTestConnection = async () => {
    if (!apiKey.trim()) {
      setTestResult({ success: false, message: "Vui lòng nhập API Key trước khi kiểm tra." });
      return;
    }

    setTesting(true);
    setTestResult(null);

    try {
      const res = await aiService.validateConnection({ provider, model, apiKey });
      if (res.isValid) {
        aiService.saveConfig({ provider, model, apiKey });
        setTestResult({
          success: true,
          message: res.message || "Kết nối AI thành công! Cấu hình đã được lưu trên thiết bị.",
        });
      } else {
        setTestResult({
          success: false,
          message: res.message || "Xác thực API Key thất bại.",
        });
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        message: err.message || "Không thể kết nối tới máy chủ kiểm tra API Key.",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveOnly = () => {
    if (!apiKey.trim()) {
      setTestResult({ success: false, message: "Vui lòng nhập API Key." });
      return;
    }
    aiService.saveConfig({ provider, model, apiKey });
    setTestResult({
      success: true,
      message: "Đã lưu cấu hình thành công!",
    });
    setTimeout(() => onClose(), 800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 p-4 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-md rounded-2xl border border-slate/20 bg-white p-6 shadow-2xl">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 text-slate hover:text-navy"
          aria-label="Đóng"
        >
          <X size={18} />
        </button>

        <div className="flex items-center gap-2.5">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brass/10 text-brass">
            <KeyRound size={20} />
          </span>
          <div>
            <h2 className="font-display text-lg font-bold text-navy">Cài đặt API Key AI (BYOK)</h2>
            <p className="text-xs text-slate">Bring Your Own Key · Tự mang API Key của bạn</p>
          </div>
        </div>

        <div className="mt-5 space-y-4 text-xs font-sans">
          <div className="flex items-center gap-2 rounded-xl border border-navy bg-navy px-3 py-2.5 text-white">
            <Sparkles size={14} className="shrink-0 text-brass" />
            <div>
              <p className="font-bold">Google Gemini</p>
              <p className="text-[11px] text-white/70">Key miễn phí trên Google AI Studio.</p>
            </div>
          </div>

          {/* Model Selection */}
          <div>
            <label className="block font-bold text-navy uppercase text-[10px] tracking-wider mb-1.5">
              Mô hình
            </label>
            <p className="flex h-10 items-center rounded-xl border border-slate/15 bg-offwhite px-3 font-semibold text-navy">
              Gemini 3.5 Flash Lite
            </p>
          </div>

          {/* API Key */}
          <div>
            <label className="block font-bold text-navy uppercase text-[10px] tracking-wider mb-1.5">
              API Key bí mật
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AQ.... hoặc AIza..."
              className="h-10 w-full rounded-xl border border-slate/20 bg-white px-3 font-mono text-xs text-navy outline-none focus:border-navy focus:ring-2 focus:ring-navy/10"
            />
            <p className="mt-1.5 text-[10px] text-slate/80 leading-relaxed">
              * Lấy API Key chính thức tại{" "}
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-navy underline hover:text-brass transition-colors"
              >
                Google AI Studio
              </a>
              . Key chỉ được lưu an toàn trong trình duyệt của bạn.
            </p>
          </div>

          {/* Test Status Message */}
          {testResult && (
            <div
              className={`flex items-start gap-2 rounded-xl p-3 ${
                testResult.success
                  ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              {testResult.success ? (
                <CheckCircle2 size={16} className="shrink-0 text-emerald-600 mt-0.5" />
              ) : (
                <XCircle size={16} className="shrink-0 text-rose-600 mt-0.5" />
              )}
              <span className="text-xs leading-relaxed">{testResult.message}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              disabled={testing}
              onClick={handleTestConnection}
            >
              {testing ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> Đang kiểm tra...
                </>
              ) : (
                "Kiểm tra kết nối"
              )}
            </Button>
            <Button
              type="button"
              className="flex-1"
              disabled={testing || !apiKey}
              onClick={handleSaveOnly}
            >
              Lưu cấu hình
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
