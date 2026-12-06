import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { StoreProvider } from '@/context/store-context';
import { ToastProvider } from '@/components/ui/toast';
import { Navbar } from '@/components/navbar';
import { OfflineBanner } from '@/components/offline-banner';
import { DemoUserSwitcher } from '@/components/demo-user-switcher';
import { RecoveryLinkRedirect } from '@/components/recovery-link-redirect';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Gateway Gas — Internal Multi-Branch Portal',
  description: 'Multi-branch operations, cylinder brand exchange, POS, and rider logistics.',
  manifest: '/manifest.json',
  icons: {
    icon: '/icon.svg',
    apple: '/icon.svg',
  },
};

export const viewport: Viewport = {
  themeColor: '#c2410c',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen overflow-x-clip bg-surface-canvas text-slate-900 antialiased flex flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-slate-900 focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-brand-600"
        >
          Skip to main content
        </a>
        <RecoveryLinkRedirect />
        <StoreProvider>
          <ToastProvider>
            <OfflineBanner />
            <DemoUserSwitcher />
            <Navbar />
            <main id="main-content" tabIndex={-1} className="w-full min-w-0 flex-1 outline-none">
              {children}
            </main>
          </ToastProvider>
        </StoreProvider>
      </body>
    </html>
  );
}
