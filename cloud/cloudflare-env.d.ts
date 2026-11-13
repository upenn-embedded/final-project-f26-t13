declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    PAW_OWNER_EMAIL?: string;
    PAW_DEVICE_API_KEY?: string;
  }
}
