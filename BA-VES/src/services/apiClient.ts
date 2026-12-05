// HTTP Client for BA-VES Platform
// Supports Bearer Token, Silent Refresh on 401, BYOK headers, and standard error handling.
import { isAdminRole, isExpertRole, isInstructorRole, isLearnerRole } from "../utils/roles";

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5291";

const ACCESS_TOKEN_KEY = "baves_access_token";
const REFRESH_TOKEN_KEY = "baves_refresh_token";
const USER_KEY = "baves_user_profile";
const BYOK_CONFIG_KEY = "baves_byok_config";
const AI_USAGE_LOGS_KEY = "baves_ai_usage_logs";

export interface ByokConfig {
  provider: "OpenAI" | "Gemini";
  model: string;
  apiKey: string;
}

export interface AiUsageEntry {
  id: string;
  timestamp: string;
  keyMask: string;
  provider: "OpenAI" | "Gemini" | string;
  model: string;
  endpoint: string;
  feature: string;
  status: "success" | "error";
  statusCode: number;
  durationMs: number;
  tokens: number;
  isEstimatedTokens: boolean;
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "Chưa gắn";
  if (trimmed.length <= 10) return `${trimmed.slice(0, 3)}***${trimmed.slice(-2)}`;
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

export function getAiUsageLogs(): AiUsageEntry[] {
  const raw = localStorage.getItem(AI_USAGE_LOGS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearAiUsageLogs() {
  localStorage.removeItem(AI_USAGE_LOGS_KEY);
}

function resolveAiFeatureLabel(endpoint: string): string {
  if (endpoint.includes("/api/ai/connections/validate")) return "Kiểm tra kết nối AI";
  if (endpoint.includes("/coach")) return "AI Coach";
  if (endpoint.includes("/events")) return "Biến cố mô phỏng";
  if (endpoint.includes("/messages")) return "Phỏng vấn Stakeholder AI";
  if (endpoint.includes("/analysis")) return "Phân tích yêu cầu AI";
  if (endpoint.includes("/assessment")) return "Chấm điểm & Đánh giá AI";
  if (endpoint.includes("/planning")) return "Lập kế hoạch BA";
  return "Tác vụ AI";
}

function isAiTrackedEndpoint(endpoint: string, method: string): boolean {
  if (endpoint.includes("/api/ai")) return true;
  if (method !== "GET") {
    return (
      endpoint.includes("/simulations") ||
      endpoint.includes("/analysis") ||
      endpoint.includes("/assessment") ||
      endpoint.includes("/coach")
    );
  }
  return false;
}

function recordAiUsage(entry: AiUsageEntry) {
  try {
    const existing = getAiUsageLogs();
    const updated = [entry, ...existing].slice(0, 200);
    localStorage.setItem(AI_USAGE_LOGS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
}

export function getStoredTokens() {
  return {
    accessToken: localStorage.getItem(ACCESS_TOKEN_KEY),
    refreshToken: localStorage.getItem(REFRESH_TOKEN_KEY),
  };
}

export function setStoredTokens(accessToken: string, refreshToken: string) {
  localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  scheduleProactiveRefresh();
}

export function clearStoredAuth() {
  clearProactiveRefresh();
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getStoredByokConfig(): ByokConfig | null {
  const raw = localStorage.getItem(BYOK_CONFIG_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ByokConfig;
    // ChatGPT/OpenAI không còn được chọn: key trả phí dễ chặn người học.
    if (!parsed?.apiKey || parsed.provider !== "Gemini") {
      if (parsed?.provider && parsed.provider !== "Gemini") {
        localStorage.removeItem(BYOK_CONFIG_KEY);
      }
      return null;
    }
    return { provider: "Gemini", model: "gemini-3.5-flash-lite", apiKey: parsed.apiKey };
  } catch {
    return null;
  }
}

export function setStoredByokConfig(config: ByokConfig) {
  localStorage.setItem(
    BYOK_CONFIG_KEY,
    JSON.stringify({
      ...config,
      provider: "Gemini" satisfies ByokConfig["provider"],
      model: "gemini-3.5-flash-lite",
    })
  );
}

export function clearStoredByokConfig() {
  localStorage.removeItem(BYOK_CONFIG_KEY);
}

/** Chỉ học viên gửi API key cá nhân. Giảng viên, chuyên gia và admin dùng key của hệ thống. */
function shouldAttachLearnerByok(): boolean {
  const token = getStoredTokens().accessToken;
  if (!token) return false;
  try {
    const part = token.split(".")[1];
    if (!part) return false;
    const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const payload = JSON.parse(atob(padded)) as {
      role?: string | string[];
      roles?: string | string[];
    };
    const raw = payload.role ?? payload.roles ?? [];
    const roles = (Array.isArray(raw) ? raw : [raw]).map((role) => String(role));
    if (isAdminRole(roles) || isExpertRole(roles) || isInstructorRole(roles)) return false;
    return isLearnerRole(roles);
  } catch {
    return false;
  }
}

function learnerByokHeaders(): Record<string, string> {
  if (!shouldAttachLearnerByok()) return {};
  const byok = getStoredByokConfig();
  if (!byok?.apiKey) return {};
  return {
    "X-AI-Provider": byok.provider,
    "X-AI-Model": byok.model,
    "X-AI-Key": byok.apiKey,
  };
}

export class ApiError extends Error {
  status: number;
  data: any;

  constructor(status: number, message: string, data?: any) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

/** Single-flight refresh — tránh race xoay refresh token giữa nhiều request/tab logic. */
let refreshPromise: Promise<string> | null = null;
let proactiveRefreshTimer: ReturnType<typeof setTimeout> | null = null;

function parseJwtExpSeconds(token: string): number | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

function clearProactiveRefresh() {
  if (proactiveRefreshTimer != null) {
    clearTimeout(proactiveRefreshTimer);
    proactiveRefreshTimer = null;
  }
}

function redirectToLogin() {
  if (!window.location.hash.includes("/login")) {
    window.location.hash = "#/login";
  }
}

function forceSessionExpired() {
  clearStoredAuth();
  redirectToLogin();
}

/**
 * Làm mới access token. Chỉ xoá session khi server từ chối refresh (token thật sự hết hạn/invalid).
 * Lỗi mạng không được đá user ra login.
 */
export async function refreshAccessToken(): Promise<string> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const { refreshToken } = getStoredTokens();
    if (!refreshToken) {
      forceSessionExpired();
      throw new ApiError(401, "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    }

    let refreshRes: Response;
    try {
      refreshRes = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
    } catch (err: any) {
      throw new ApiError(0, err?.message || "Không thể làm mới phiên. Kiểm tra kết nối mạng.");
    }

    if (!refreshRes.ok) {
      forceSessionExpired();
      throw new ApiError(401, "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    }

    const data = (await refreshRes.json()) as {
      accessToken?: string;
      refreshToken?: string;
    };
    if (!data.accessToken || !data.refreshToken) {
      forceSessionExpired();
      throw new ApiError(401, "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    }

    setStoredTokens(data.accessToken, data.refreshToken);
    return data.accessToken;
  })().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

/** Refresh trước khi access token hết hạn (~60s) để tránh 401 hàng loạt trên instructor. */
export function scheduleProactiveRefresh() {
  clearProactiveRefresh();
  const { accessToken, refreshToken } = getStoredTokens();
  if (!accessToken || !refreshToken) return;

  const exp = parseJwtExpSeconds(accessToken);
  if (!exp) return;

  const msUntilRefresh = exp * 1000 - Date.now() - 60_000;
  const delay = Number.isFinite(msUntilRefresh) ? Math.max(5_000, msUntilRefresh) : 5_000;

  proactiveRefreshTimer = setTimeout(() => {
    void refreshAccessToken().catch(() => {
      /* lần API kế tiếp sẽ thử lại; không đá login vì lỗi tạm thời */
    });
  }, delay);
}

export interface PagedList<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  isRetry = false
): Promise<T> {
  const url = endpoint.startsWith("http") ? endpoint : `${API_BASE_URL}${endpoint}`;
  const tokens = getStoredTokens();
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(options.headers as Record<string, string>),
    ...learnerByokHeaders(),
  };

  // FormData: để browser tự gắn multipart boundary.
  if (isFormData) {
    delete headers["Content-Type"];
  }

  if (tokens.accessToken && !headers["Authorization"]) {
    headers["Authorization"] = `Bearer ${tokens.accessToken}`;
  }

  const method = (options.method || "GET").toUpperCase();
  const shouldTrackAi = Boolean(headers["X-AI-Key"] && isAiTrackedEndpoint(endpoint, method));
  const startedAt = shouldTrackAi ? Date.now() : 0;

  let response: Response;
  // Tránh spinner treo vô hạn khi API chết / không phản hồi.
  const timeoutMs = 20_000;
  const timeoutController = !options.signal ? new AbortController() : null;
  const timeoutId = timeoutController
    ? window.setTimeout(() => timeoutController.abort(), timeoutMs)
    : null;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      signal: options.signal ?? timeoutController!.signal,
    });
  } catch (err: any) {
    if (shouldTrackAi) {
      recordAiUsage({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        keyMask: maskApiKey(headers["X-AI-Key"]),
        provider: headers["X-AI-Provider"] || "Unknown",
        model: headers["X-AI-Model"] || "Unknown",
        endpoint,
        feature: resolveAiFeatureLabel(endpoint),
        status: "error",
        statusCode: 0,
        durationMs: Date.now() - startedAt,
        tokens: 0,
        isEstimatedTokens: true,
      });
    }
    const aborted = err?.name === "AbortError";
    throw new ApiError(
      0,
      aborted
        ? "Máy chủ không phản hồi (hết thời gian chờ). Kiểm tra API đang chạy."
        : err.message || "Lỗi kết nối tới máy chủ."
    );
  } finally {
    if (timeoutId != null) window.clearTimeout(timeoutId);
  }

  // Silent refresh on 401 — không clear session khi lỗi mạng / lỗi retry sau refresh.
  if (response.status === 401 && !isRetry && !endpoint.includes("/api/auth/")) {
    if (tokens.refreshToken || getStoredTokens().refreshToken) {
      const newToken = await refreshAccessToken();
      return request<T>(
        endpoint,
        {
          ...options,
          headers: {
            ...(options.headers as Record<string, string> | undefined),
            Authorization: `Bearer ${newToken}`,
          },
        },
        true
      );
    }
    forceSessionExpired();
    throw new ApiError(401, "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
  }

  if (response.status === 204) {
    return null as T;
  }

  const contentType = response.headers.get("content-type");
  const isJson = contentType && contentType.includes("application/json");
  const data = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    let errorMessage = "Đã xảy ra lỗi máy chủ.";
    if (data && typeof data === "object") {
      const fieldErrors =
        data.errors ||
        (data.extensions && typeof data.extensions === "object"
          ? data.extensions.errors
          : undefined);
      if (fieldErrors && typeof fieldErrors === "object") {
        const errorList = Object.values(fieldErrors).flat().filter(Boolean);
        if (errorList.length > 0) {
          errorMessage = errorList.map(String).join("\n");
        } else if (typeof data.detail === "string" && data.detail) {
          errorMessage = data.detail;
        } else if (typeof data.message === "string" && data.message) {
          errorMessage = data.message;
        } else if (typeof data.title === "string" && data.title) {
          errorMessage = data.title;
        }
      } else if (typeof data.detail === "string" && data.detail) {
        errorMessage = data.detail;
      } else if (typeof data.message === "string" && data.message) {
        errorMessage = data.message;
      } else if (typeof data.title === "string" && data.title) {
        errorMessage = data.title;
      }
    } else if (typeof data === "string" && data.length > 0) {
      errorMessage = data;
    }
    if (shouldTrackAi) {
      recordAiUsage({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        keyMask: maskApiKey(headers["X-AI-Key"]),
        provider: headers["X-AI-Provider"] || "Unknown",
        model: headers["X-AI-Model"] || "Unknown",
        endpoint,
        feature: resolveAiFeatureLabel(endpoint),
        status: "error",
        statusCode: response.status,
        durationMs: Date.now() - startedAt,
        tokens: 0,
        isEstimatedTokens: true,
      });
    }
    throw new ApiError(response.status, errorMessage, data);
  }

  if (shouldTrackAi) {
    const reportedTokens =
      (data && typeof data === "object" && (
        data.usage?.totalTokens ??
        data.usage?.total_tokens ??
        data.tokenUsage?.totalTokens ??
        data.tokensUsed
      )) ||
      0;
    const reqSize = typeof options.body === "string" ? options.body.length : 0;
    const resSize = typeof data === "string" ? data.length : JSON.stringify(data ?? "").length;
    const estimatedTokens = Math.max(1, Math.ceil((reqSize + resSize) / 4));
    recordAiUsage({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      keyMask: maskApiKey(headers["X-AI-Key"]),
      provider: headers["X-AI-Provider"] || "Unknown",
      model: headers["X-AI-Model"] || "Unknown",
      endpoint,
      feature: resolveAiFeatureLabel(endpoint),
      status: "success",
      statusCode: response.status,
      durationMs: Date.now() - startedAt,
      tokens: Number(reportedTokens) > 0 ? Number(reportedTokens) : estimatedTokens,
      isEstimatedTokens: !(Number(reportedTokens) > 0),
    });
  }

  return data as T;
}

async function requestPaged<T>(
  endpoint: string,
  options: RequestInit = {},
  isRetry = false
): Promise<PagedList<T>> {
  const url = endpoint.startsWith("http") ? endpoint : `${API_BASE_URL}${endpoint}`;
  const tokens = getStoredTokens();
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(options.headers as Record<string, string>),
    ...learnerByokHeaders(),
  };

  if (isFormData) {
    delete headers["Content-Type"];
  }

  if (tokens.accessToken && !headers["Authorization"]) {
    headers["Authorization"] = `Bearer ${tokens.accessToken}`;
  }

  let response: Response;
  const timeoutController = !options.signal ? new AbortController() : null;
  const timeoutId = timeoutController
    ? window.setTimeout(() => timeoutController.abort(), 20_000)
    : null;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      signal: options.signal ?? timeoutController!.signal,
    });
  } catch (err: any) {
    const aborted = err?.name === "AbortError";
    throw new ApiError(
      0,
      aborted
        ? "Máy chủ không phản hồi (hết thời gian chờ). Kiểm tra API đang chạy."
        : err.message || "Lỗi kết nối tới máy chủ."
    );
  } finally {
    if (timeoutId != null) window.clearTimeout(timeoutId);
  }

  if (response.status === 401 && !isRetry && !endpoint.includes("/api/auth/")) {
    if (tokens.refreshToken || getStoredTokens().refreshToken) {
      const newToken = await refreshAccessToken();
      return requestPaged<T>(
        endpoint,
        {
          ...options,
          headers: {
            ...(options.headers as Record<string, string> | undefined),
            Authorization: `Bearer ${newToken}`,
          },
        },
        true
      );
    }
    forceSessionExpired();
    throw new ApiError(401, "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
  }

  if (response.status === 204) {
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 0 };
  }

  const contentType = response.headers.get("content-type");
  const isJson = contentType && contentType.includes("application/json");
  const data = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    let errorMessage = "Đã xảy ra lỗi máy chủ.";
    if (data && typeof data === "object") {
      if (typeof data.detail === "string" && data.detail) errorMessage = data.detail;
      else if (typeof data.message === "string" && data.message) errorMessage = data.message;
      else if (typeof data.title === "string" && data.title) errorMessage = data.title;
    } else if (typeof data === "string" && data.length > 0) {
      errorMessage = data;
    }
    throw new ApiError(response.status, errorMessage, data);
  }

  const items = (Array.isArray(data) ? data : []) as T[];
  const total = Number(response.headers.get("X-Total-Count") || items.length);
  const page = Number(response.headers.get("X-Page") || 1);
  const pageSize = Number(response.headers.get("X-Page-Size") || items.length || 10);
  const totalPages = Number(
    response.headers.get("X-Total-Pages") ||
      (pageSize > 0 ? Math.ceil(total / pageSize) : 0)
  );

  return { items, page, pageSize, total, totalPages };
}

export const apiClient = {
  get: <T>(url: string, headers?: Record<string, string>) =>
    request<T>(url, { method: "GET", headers }),
  getPaged: <T>(url: string, headers?: Record<string, string>) =>
    requestPaged<T>(url, { method: "GET", headers }),
  post: <T>(url: string, body?: any, headers?: Record<string, string>) =>
    request<T>(url, {
      method: "POST",
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers,
    }),
  /** Multipart upload — không set Content-Type để browser gắn boundary. */
  postForm: <T>(url: string, formData: FormData, headers?: Record<string, string>) =>
    request<T>(url, {
      method: "POST",
      body: formData,
      headers,
    }),
  put: <T>(url: string, body?: any, headers?: Record<string, string>) =>
    request<T>(url, {
      method: "PUT",
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers,
    }),
  patch: <T>(url: string, body?: any, headers?: Record<string, string>) =>
    request<T>(url, {
      method: "PATCH",
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers,
    }),
  delete: <T>(url: string, headers?: Record<string, string>) =>
    request<T>(url, { method: "DELETE", headers }),
};
