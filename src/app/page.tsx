"use client";

import Image from "next/image";
import PushSetup from "@/components/PushSetup";
import styles from "./page.module.css";

export default function Home() {
  return (
    <div className={styles.page}>
      <main className={styles.main}>
        {/* 🔔 Push通知セットアップ */}
        <PushSetup />

        <h1>査定予約システム</h1>

        <Image
          className={styles.logo}
          src="/next.svg"
          alt="Next.js logo"
          width={180}
          height={38}
          priority
        />

        <p>このページを開いた時に通知許可ダイアログが出ればOKやで。</p>

        <ol>
          <li>通知を「許可」したら、Firebaseからデバイストークンが取得されます。</li>
          <li>トークンは自動的にSupabaseに保存されるようになります。</li>
        </ol>

        <div className={styles.ctas}>
          <a
            className={styles.primary}
            href="https://nextjs.org"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Image
              className={styles.logo}
              src="/vercel.svg"
              alt="Vercel logomark"
              width={20}
              height={20}
            />
            Next.js公式サイトへ
          </a>
        </div>
      </main>

      <footer className={styles.footer}>
        <p>© 2025 査定予約システム</p>
      </footer>
    </div>
  );
}
