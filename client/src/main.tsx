import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { installMobileKeyboardScrollFix } from "./lib/mobileKeyboardScrollFix";
import { installViewportShortfallFix } from "./lib/viewportShortfall";
import { installNoMultiClickSelect } from "./lib/noMultiClickSelect";

installMobileKeyboardScrollFix();
installViewportShortfallFix();
installNoMultiClickSelect();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then((registration) => {
        console.log('ServiceWorker registered:', registration.scope);
      })
      .catch((error) => {
        console.log('ServiceWorker registration failed:', error);
      });
  });
}

createRoot(document.getElementById("root")!).render(<App />);
