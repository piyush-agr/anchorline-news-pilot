import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["imapflow", "mailparser", "nodemailer"],
};

export default config;
