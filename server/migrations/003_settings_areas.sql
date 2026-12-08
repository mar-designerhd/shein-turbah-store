-- إعدادات المتجر (صف واحد id=1) ومناطق التوصيل
CREATE TABLE IF NOT EXISTS settings (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  store_name VARCHAR(200) NOT NULL DEFAULT '',
  whatsapp_number VARCHAR(20) NOT NULL DEFAULT '',
  delivery_number VARCHAR(20) NOT NULL DEFAULT '',
  free_delivery_threshold INT UNSIGNED NOT NULL DEFAULT 0,
  default_delivery_fee INT UNSIGNED NOT NULL DEFAULT 0,
  address VARCHAR(300) NOT NULL DEFAULT '',
  working_hours VARCHAR(200) NOT NULL DEFAULT '',
  announcement_text VARCHAR(500) NOT NULL DEFAULT '',
  banners_json TEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS delivery_areas (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name_ar VARCHAR(200) NOT NULL,
  fee INT UNSIGNED NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
