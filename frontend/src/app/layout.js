
import "./globals.css";

export const metadata = {
  title: "MiniBank | Simple Digital Banking",
  description:
    "Manage your MiniBank account, deposits, withdrawals, and transaction history.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
