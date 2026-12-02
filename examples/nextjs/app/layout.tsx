import Script from 'next/script'
import type { ReactNode } from 'react'

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {/* The browser SDK. The site key (ib_pk_…) is public; the secret key never leaves the server. */}
        {process.env.NEXT_PUBLIC_IONBLINK_SITE_KEY && (
          <Script src="https://api.ionblink.com/sdk/v1.js" data-key={process.env.NEXT_PUBLIC_IONBLINK_SITE_KEY} strategy="afterInteractive" />
        )}
      </body>
    </html>
  )
}
