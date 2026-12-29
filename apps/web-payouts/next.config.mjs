/** @type {import('next').NextConfig} */
export default {
  // The SDK is consumed from source inside the workspace.
  transpilePackages: ["@asterism/sdk"],
  // Do not let Next.js write an AGENTS.md into the app.
  agentRules: false,
  experimental: { agentUpgrade: false },
};
