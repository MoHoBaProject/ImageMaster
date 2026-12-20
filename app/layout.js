import "./globals.css";
import ServiceWorkerRegister from "./ServiceWorkerRegister";
import Nav from "./components/Nav";

export const metadata = {
  title: "ImageMaster",
  description: "Generate and edit images with AI",
  applicationName: "ImageMaster",
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    title: "ImageMaster",
    statusBarStyle: "black",
  },
};

export const viewport = {
  themeColor: "#151c30",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <Nav />
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
