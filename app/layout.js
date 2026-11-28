import "./globals.css";

export const metadata = {
  title: "CF Image Studio",
  description: "Generate and edit images with Cloudflare Workers AI",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
