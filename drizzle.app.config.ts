import { defineConfig } from "drizzle-kit";

/** Migrations for the control-plane database (users, households, sessions). */
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/app-schema.ts",
  out: "./drizzle-app",
  dbCredentials: {
    url: `${process.env.LEDGERLY_DATA_DIR ?? "data"}/app.db`,
  },
});
