# Diff Checker

Ứng dụng desktop so sánh văn bản, viết bằng Tauri 2, Rust và React.

## Chạy ứng dụng

```powershell
npm install
npm run tauri dev
```

Build bản phát hành: `npm run tauri build`

## Kiểm thử

```powershell
npm test
cd src-tauri; cargo test
```

## Phím tắt

- `Ctrl+Enter`: so sánh
- `F7` / `Shift+F7` hoặc `Alt+↓` / `Alt+↑`: thay đổi kế tiếp / trước đó
- `Ctrl+Z`: hoàn tác merge
- `Ctrl+Y` hoặc `Ctrl+Shift+Z`: làm lại

## Cấu trúc

- `src-tauri/src/diff.rs`, `merge.rs`, `files.rs`: lõi Rust
- `src/lib/collapse.ts`: dựng các dòng hiển thị, thu gọn và điều hướng
- `src/components/`: giao diện
