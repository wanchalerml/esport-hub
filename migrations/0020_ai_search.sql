-- #esport-ai-general (Kelvin 3 ธ.ค. 2569 07:35): แอดมิน AI ค้นหาออนไลน์ (Anthropic web search · $10/1,000 ครั้ง)
-- นับค่าค้นรวมในเพดาน $30 เดิม + แยกเพดานย่อย AI_SEARCH_MONTHLY_USD · 5 ครั้ง/คน/วัน · เพิ่มอย่างเดียว
ALTER TABLE ai_admin_usage_monthly ADD COLUMN search_requests INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_usage_monthly ADD COLUMN search_micro INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_user_daily ADD COLUMN searches INTEGER NOT NULL DEFAULT 0;
