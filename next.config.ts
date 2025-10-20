/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    // ✅ 本番ビルド中は ESLint エラーでコケないようにする
    ignoreDuringBuilds: true,
  },
  // もし TypeScript の型エラーも許容したいなら（任意）
  // typescript: {
  //   ignoreBuildErrors: true,
  // },
};

module.exports = nextConfig;
