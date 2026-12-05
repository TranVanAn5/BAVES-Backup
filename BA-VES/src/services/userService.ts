import { API_BASE_URL, apiClient, type PagedList } from "./apiClient";
import type { UserProfile } from "./authService";

/** Ảnh đại diện lưu trên API (/uploads/...) cần URL tuyệt đối khi hiển thị. */
export function resolveAvatarUrl(url: string | null | undefined): string | undefined {
  const raw = (url || "").trim();
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw) || raw.startsWith("data:") || raw.startsWith("blob:")) return raw;
  const base = API_BASE_URL.replace(/\/$/, "");
  return raw.startsWith("/") ? `${base}${raw}` : `${base}/${raw}`;
}

export const USERS_PAGE_SIZE = 10;

export interface UpdateProfilePayload {
  fullName: string;
  avatarUrl?: string | null;
  phoneNumber?: string | null;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface UpdateUserRolesPayload {
  roles: string[];
}

export interface UpdateUserStatusPayload {
  status: "Active" | "Suspended" | "Archived" | number;
}

export interface CreateAdminUserPayload {
  email: string;
  fullName: string;
  password: string;
  roles: string[];
}

export interface UpdateAdminUserPayload {
  email: string;
  fullName: string;
  newPassword?: string | null;
  roles?: string[];
}

export const userService = {
  // GET /api/users/me: Lấy thông tin cá nhân của người dùng hiện tại
  async getMe(): Promise<UserProfile> {
    return apiClient.get<UserProfile>("/api/users/me");
  },

  // PUT /api/users/me: Cập nhật thông tin cá nhân (họ tên, ảnh đại diện)
  async updateMe(payload: UpdateProfilePayload): Promise<UserProfile> {
    return apiClient.put<UserProfile>("/api/users/me", payload);
  },

  async uploadAvatar(file: File): Promise<UserProfile> {
    const form = new FormData();
    form.append("file", file);
    return apiClient.postForm<UserProfile>("/api/users/me/avatar", form);
  },

  // POST /api/users/me/change-password: Đổi mật khẩu tài khoản hiện tại
  async changePassword(payload: ChangePasswordPayload): Promise<{ message: string }> {
    return apiClient.post<{ message: string }>("/api/users/me/change-password", payload);
  },

  // GET /api/users: Lấy danh sách tài khoản (phân trang backend, mặc định 10/trang)
  async getUsers(params?: {
    search?: string;
    role?: string;
    status?: string | number;
    page?: number;
    pageSize?: number;
  }): Promise<PagedList<UserProfile>> {
    const searchParams = new URLSearchParams();
    if (params?.search) searchParams.append("search", params.search);
    if (params?.role && params.role !== "ALL") searchParams.append("role", params.role);
    if (params?.status !== undefined && params.status !== "ALL") searchParams.append("status", String(params.status));
    searchParams.append("page", String(params?.page ?? 1));
    searchParams.append("pageSize", String(params?.pageSize ?? USERS_PAGE_SIZE));
    const qs = searchParams.toString() ? `?${searchParams.toString()}` : "";
    return apiClient.getPaged<UserProfile>(`/api/users${qs}`);
  },

  // GET /api/users/{id}: Lấy thông tin chi tiết một tài khoản theo ID
  async getUserById(id: number): Promise<UserProfile> {
    return apiClient.get<UserProfile>(`/api/users/${id}`);
  },

  // PUT /api/users/{id}/roles: Admin cập nhật vai trò người dùng (LEARNER, INSTRUCTOR, BAEXPERT, ADMIN)
  async updateUserRoles(id: number, roles: string[]): Promise<UserProfile> {
    return apiClient.put<UserProfile>(`/api/users/${id}/roles`, { roles });
  },

  // PATCH /api/users/{id}/status: Admin cập nhật trạng thái tài khoản (Active = 0, Suspended = 1, Archived = 2)
  async updateUserStatus(id: number, status: "Active" | "Suspended" | "Archived" | number): Promise<UserProfile> {
    return apiClient.patch<UserProfile>(`/api/users/${id}/status`, { status });
  },

  // POST /api/users: Admin tạo tài khoản mới
  async createUser(payload: CreateAdminUserPayload): Promise<UserProfile> {
    return apiClient.post<UserProfile>("/api/users", payload);
  },

  // PUT /api/users/{id}: Admin cập nhật hồ sơ / mật khẩu / vai trò
  async updateUser(id: number, payload: UpdateAdminUserPayload): Promise<UserProfile> {
    return apiClient.put<UserProfile>(`/api/users/${id}`, payload);
  },
};

