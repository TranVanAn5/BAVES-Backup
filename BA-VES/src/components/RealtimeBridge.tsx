import { useEffect } from "react";
import { useApp } from "../contexts/AppContext";
import { startRealtime, stopRealtime } from "../services/realtimeClient";

/** Kết nối SignalR khi đã đăng nhập; ngắt khi logout. */
export function RealtimeBridge() {
  const { user } = useApp();

  useEffect(() => {
    if (!user) {
      void stopRealtime();
      return;
    }

    void startRealtime().catch(() => {
      /* bell/chat vẫn hoạt động qua REST nếu hub chưa sẵn sàng */
    });

    return () => {
      void stopRealtime();
    };
  }, [user?.id]);

  return null;
}
