# BA-VES backup snapshot

Bản sao cục bộ của workspace `D:\BA-VES` (FE + BE + `docs`), **không** gắn remote của repo đang làm việc.

- Nguồn: `D:\BA-VES`
- Bản sao: `D:\BA-VES-backup`
- Đồng bộ lần cuối: 2026-12-05, theo đúng thư mục đang làm việc (kể cả phần chưa commit ở repo chính)
- Đã loại: `node_modules`, `bin`/`obj`, `dist`, `.git` của FE/BE, `.env`, avatar upload
- Repo đang dùng tại `D:\BA-VES` không bị đổi remote

## Đẩy lên GitHub dự phòng

Remote đã gắn `https://github.com/TranVanAn5/BAVES-Backup.git`.

```powershell
cd D:\BA-VES-backup
git push origin main
```
