// app/layout.tsx
import type { Metadata } from 'next';
import { JetBrains_Mono, Poppins } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/Providers';

const poppins = Poppins({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: 'Virtual Class Studio',
  description:
    'Real-time collaborative coding studio, synchronized teaching board, live audio/video classroom, and interactive learning platform.',
  icons: {
    icon: '/assets/aistudio/81a5adb22210b056e2d0deeefc9e63e7_f145dbd4.jpg',
    apple: '/assets/aistudio/81a5adb22210b056e2d0deeefc9e63e7_f145dbd4.jpg',
  },
  openGraph: {
    title: 'Virtual Class Studio',
    description:
      'Learn to code, watch it happen, and build together in a synchronized virtual coding classroom.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Virtual Class Studio',
    description:
      'Real-time collaborative coding studio and synchronized virtual learning platform.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`dark ${poppins.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/extension-guard.js" />
      </head>
      <body
        suppressHydrationWarning
        className={`${poppins.className} min-h-dvh w-full bg-[#0E0F13] text-[#F5F5F7] selection:bg-[#8B7CFF]/30 selection:text-white`}
      >
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
