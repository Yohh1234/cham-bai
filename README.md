# Chấm trắc nghiệm bằng camera

Web app giúp giáo viên chấm bài trắc nghiệm A–D bằng camera điện thoại: tạo khối phiếu tô để chèn vào đề, chụp bài làm, xem điểm và xuất Excel.

**Mở app:** `https://{TEN-TAI-KHOAN}.github.io/{TEN-REPO}/`

## Dành cho giáo viên

### Mở app
- Mở link bằng **Chrome** (Android, máy tính) hoặc **Safari** (iPhone, iPad).
- Nếu nhận link qua Zalo, Messenger: chọn "Mở bằng trình duyệt" rồi mới dùng. Trình duyệt bên trong các app nhắn tin có thể không tải được file hoặc không giữ được dữ liệu.
- Cần có mạng khi mở app.

### Thêm vào Màn hình chính (nên làm trước khi tạo bài)
- **iPhone, iPad:** mở bằng Safari, bấm nút Chia sẻ, chọn **Thêm vào MH chính**.
- **Android:** mở bằng Chrome, bấm nút ⋮, chọn **Thêm vào màn hình chính**.

Trên iPhone và iPad, dữ liệu trong biểu tượng ở Màn hình chính và dữ liệu trong Safari **tách riêng nhau**. Hãy thêm biểu tượng trước, sau đó luôn mở app từ biểu tượng đó.

### Các bước chấm
1. Tạo bài kiểm tra, vào tab **Phiếu**, tải khối phiếu và chèn vào đề (Word). Giữ nguyên tỉ lệ khi in.
2. Tab **Đáp án**: chạm chọn, hoặc chụp một phiếu đã tô đáp án.
3. Tab **Danh sách lớp**: dán SBD và họ tên từ Excel (không bắt buộc).
4. Tab **Chấm bài**: chụp từng bài, kiểm tra các câu được đánh dấu cần xem rồi bấm lưu.
5. Tab **Kết quả**: xem điểm, bấm **Xuất Excel**.

### Dữ liệu nằm ở đâu
- Bài, danh sách lớp và điểm chỉ lưu **trên trình duyệt của máy đang dùng**, không gửi lên máy chủ nào. Ảnh bài làm được xử lý ngay trên máy và không lưu lại.
- Mở trên máy khác sẽ **không thấy** dữ liệu cũ. Nên tạo bài ngay trên điện thoại dùng để chấm.
- Ai dùng chung trình duyệt này đều thấy dữ liệu. Không dùng app trên máy công cộng.
- Mỗi lúc chỉ mở app ở **một** tab. Mở cùng một bài ở hai tab có thể làm mất kết quả vừa chấm.

### Tránh mất dữ liệu
Dữ liệu sẽ mất nếu xoá dữ liệu trình duyệt, dùng chế độ ẩn danh, hoặc mất máy. Safari trên iPhone còn có thể tự xoá dữ liệu của trang không được mở trong khoảng 7 ngày; thêm app vào Màn hình chính giúp tránh việc này.

**Bấm "Xuất Excel" ngay sau mỗi buổi chấm.** File Excel giữ được điểm nhưng không nhập ngược lại vào app được. Bản hiện tại chưa có chức năng sao lưu và nhập lại dữ liệu.

Nếu thấy thông báo "Không lưu được vào bộ nhớ trình duyệt.": kết quả vừa chấm chưa được lưu. Đừng đóng trang; hãy xuất Excel ngay, sau đó xoá bớt các bài cũ trong app rồi chấm lại bài vừa lỗi.

## Dành cho người phát triển

App là một file `index.html`, không cần build. Cùng mã nguồn chạy được cả trên GitHub Pages và trong artifact claude.ai (khi có `window.claude`). Khi đăng dạng artifact phải kèm `vendor/xlsx.full.min.js`, nếu thiếu thì không xuất được Excel.

| Đường dẫn | Nội dung |
| :--- | :--- |
| `index.html` | Toàn bộ app |
| `vendor/` | SheetJS 0.18.5 (giấy phép Apache-2.0, xem `xlsx.LICENSE.txt`) |
| `manifest.webmanifest`, `icons/` | Thêm vào Màn hình chính |
| `tests/` | Kiểm thử tự động, chỉ dùng dữ liệu giả |
| `.github/workflows/pages.yml` | Kiểm thử, đạt hết mới triển khai |

Chạy kiểm thử (cần Node.js 22 trở lên):

```
npm ci
npx playwright install chromium
npm test
```

`npm test` chạy 4 lượt H1 (390×844 và 1280×800, có và không có kho tài khoản giả lập) và bộ ảnh mô phỏng TC-SCN-901.

### Đưa lên GitHub Pages
1. Tạo tài khoản GitHub riêng cho app và một repo **public** trống. Tài khoản này không bật Pages cho repo nào khác: các trang cùng `{TEN-TAI-KHOAN}.github.io` đọc được dữ liệu trình duyệt của nhau.
2. Trong repo: **Settings → Pages → Source: GitHub Actions**. Làm bước này trước khi push.
3. Thay `{TEN-TAI-KHOAN}` và `{TEN-REPO}` ở link đầu file này, commit, rồi chạy:
   ```
   git remote add origin https://github.com/{TEN-TAI-KHOAN}/{TEN-REPO}.git
   git push -u origin main
   ```
4. Xem tiến độ ở tab **Actions**. Test hỏng thì trang cũ được giữ nguyên.

Không đưa vào repo: danh sách lớp, ảnh bài làm, file điểm của học sinh thật, tài liệu nội bộ.
