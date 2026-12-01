/** ข้อผิดพลาดที่ส่งกลับ client ได้ (code คงที่ ใช้แปลข้อความใน UI) */
export class AppError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}
export const forbidden = (code = "forbidden") => new AppError(code, 403);
export const unauthenticated = () => new AppError("not_authenticated", 401);
export const notFound = (code = "not_found") => new AppError(code, 404);
export const invalid = (code: string) => new AppError(code, 422);
