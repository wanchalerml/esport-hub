/** Hướng dẫn sử dụng (Vietnamese) — MACHINE DRAFT (ร่างแปลโดยเครื่อง) รอคนตรวจ · ดู docs/i18n-review.md */
import type { GuideText } from "../topics";

export const guide: GuideText = {
  title: "Hướng dẫn sử dụng",
  intro: "Bắt đầu dùng AaiixZ Arena từng bước, kèm ảnh chụp màn hình (ảnh dùng dữ liệu mẫu)",
  toc: "Mục lục",
  legalNote: "Xem chi tiết về dữ liệu cá nhân, điều khoản và nguyên tắc cộng đồng ở các trang bên dưới",
  topics: {
    login: {
      title: "Đăng ký / Đăng nhập",
      steps: [
        "Nhấn \"Tiếp tục với Google\" để đăng nhập bằng tài khoản Google",
        "Hoặc nhập email rồi nhấn \"Gửi liên kết đăng nhập\", sau đó mở liên kết trong email · Lần đầu, hãy nhập ngày sinh, tên người dùng và khu vực quốc gia",
      ],
    },
    install: {
      title: "Cài ứng dụng lên điện thoại",
      steps: [
        "Android / Chrome: nhấn \"Cài ứng dụng\" trên thanh ở đầu trang trò chuyện, rồi xác nhận",
        "iPhone / iPad (Safari): nhấn nút Chia sẻ, rồi chọn \"Thêm vào Màn hình chính\" · Nếu bạn mở trang từ LINE hoặc Facebook, hãy sao chép liên kết và mở bằng Chrome/Safari trước",
      ],
    },
    friends: {
      title: "Thêm bạn bè",
      steps: [
        "Mở thẻ \"Bạn bè\" và nhấn \"+ Thêm bạn\" ở trên cùng → nhờ bạn quét mã QR của bạn, hoặc nhấn \"Chia sẻ liên kết\" để gửi qua LINE/WhatsApp",
        "Hoặc gõ @tênngườidùng vào ô tìm kiếm, rồi nhấn \"Thêm bạn\"",
        "Khi có người gửi lời mời kết bạn, nhấn \"Chấp nhận\" và cuộc trò chuyện sẽ mở ngay",
      ],
    },
    chat: {
      title: "Trò chuyện, nhãn dán và ảnh",
      steps: [
        "Nhập tin nhắn vào ô ở dưới cùng và nhấn \"Gửi\" · ✓✓ màu xanh = người kia đã đọc",
        "Nhấn {smile} để gửi nhãn dán hoặc {camera} để gửi ảnh · Nhấn vào tin nhắn của chính bạn để sửa hoặc xóa",
      ],
    },
    group: {
      title: "Tạo nhóm trò chuyện",
      steps: [
        "Ở trang trò chuyện, nhấn nút {square-pen} ở góc dưới bên phải, rồi chọn \"Nhóm mới\"",
        "Chọn 2–9 người bạn, đặt tên nhóm, rồi nhấn \"Tạo nhóm\" · Nhấn {ellipsis} trong nhóm để xem thành viên, thêm bạn hoặc rời nhóm",
      ],
    },
    server: {
      title: "Tạo máy chủ, phòng và liên kết mời",
      steps: [
        "Mở thẻ \"Máy chủ\", nhập tên rồi nhấn tạo · Hoặc nhấn \"Khám phá máy chủ\" để tham gia một máy chủ công khai",
        "Trong máy chủ, quản trị viên có thể thêm phòng và tạo liên kết mời để gửi cho bạn bè",
      ],
    },
    calls: {
      title: "Gọi thoại / gọi video và phòng thoại",
      steps: [
        "Trong cuộc trò chuyện riêng, nhấn {phone} để gọi thoại hoặc {video} để gọi video",
        "Trong phòng của máy chủ, nhấn {volume-2} để vào phòng thoại nhóm",
      ],
    },
    games: {
      title: "Trò chơi và tìm đồng đội (LFG)",
      steps: [
        "Thẻ \"Trò chơi\" hiển thị các trò chơi phổ biến trong khu vực của bạn · Nhấn vào một trò chơi để xem chi tiết",
        "Ở trang trò chơi, đăng bài LFG, thêm rank/thời gian chơi của bạn rồi chờ mọi người tham gia · Bài đăng tự hết hạn",
      ],
    },
    language: {
      title: "Đổi ngôn ngữ và khu vực quốc gia",
      steps: ["Vào \"Cài đặt\", chọn ngôn ngữ ở mục Ngôn ngữ, và đổi khu vực quốc gia trong thông tin hồ sơ của bạn"],
    },
    safety: {
      title: "An toàn",
      steps: [
        "Trong cuộc trò chuyện, nhấn {ellipsis} để chặn hoặc báo cáo · Nhấn vào một tin nhắn và chọn \"Báo cáo\" để gắn cờ nội dung không phù hợp",
        "Tài khoản dưới 18 tuổi không bao giờ nhận tin nhắn từ người lạ · Người dùng 13–19 tuổi ở khu vực Thái Lan cần cha mẹ hoặc người giám hộ đồng ý qua email trước khi sử dụng ứng dụng",
      ],
    },
    data: {
      title: "Tải dữ liệu của bạn / Xóa tài khoản",
      steps: ["Trong \"Cài đặt\", nhấn \"Tải dữ liệu của tôi\" để nhận tệp dữ liệu của bạn, hoặc nhấn \"Xóa tài khoản của tôi\" và nhập để xác nhận"],
    },
    assistant: {
      title: "Trợ lý AI: giọng nói, tệp và gọi video",
      steps: [
        "Nhấn vào dòng \"Trợ lý AI\" được ghim ở đầu danh sách trò chuyện · nhấn tên trợ lý ở đầu cuộc trò chuyện để đổi tên · bật/tắt bộ nhớ hoặc xóa nó trong Cài đặt → Trợ lý AI",
        "Nhấn {mic} cạnh ô nhập để nói bằng giọng (bạn nói và trợ lý trả lời thành tiếng; nhấn lần nữa để dừng) · nhấn {paperclip} để đính kèm ảnh, PDF (tối đa 10 trang) hoặc tệp văn bản cho trợ lý đọc",
        "Nhấn {ai-video} ở đầu cuộc trò chuyện để gọi video với trợ lý · bật camera và hỏi, ví dụ \"Đây là gì?\" — trợ lý xem một ảnh tĩnh cho mỗi câu hỏi (tài khoản dưới 18 tuổi không gửi ảnh camera cho AI)",
      ],
    },
  },
};
