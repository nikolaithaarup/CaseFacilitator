import { ScrollViewStyleReset } from 'expo-router/html';

// This file is web-only and used to configure the root HTML for every
// web page during static rendering.
// The contents of this function only run in Node.js environments and
// do not have access to the DOM or browser APIs.
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="da">
      <head>
        <meta charSet="utf-8" />
        {/* Read once before Expo Router can reorder the fragment and query. */}
        <script dangerouslySetInnerHTML={{__html: captureInvitation}} />
        <title>SynapseFacilitator · Simulationsstyring</title>
        <meta name="description" content="Instruktørværktøj til fiktiv præhospital simulation. Må ikke anvendes til patientbehandling." />
        <meta name="theme-color" content="#07131d" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />

        {/* 
          Disable body scrolling on web. This makes ScrollView components work closer to how they do on native. 
          However, body scrolling is often nice to have for mobile web. If you want to enable it, remove this line.
        */}
        <ScrollViewStyleReset />

        {/* Using raw CSS styles as an escape-hatch to ensure the background color never flickers in dark-mode. */}
        <style dangerouslySetInnerHTML={{ __html: responsiveBackground }} />
        {/* Add any additional <head> elements that you want globally available on web... */}
      </head>
      <body>{children}</body>
    </html>
  );
}

const responsiveBackground = `
html, body {
  background-color: #07131d;
  color: #f8fafc;
}
body { margin: 0; }`;

// Never place a join capability in a query string, navigation state or server log.
const captureInvitation = `(() => {
  const url = new URL(location.href);
  const id = url.searchParams.get('sessionId');
  if (url.pathname !== '/join' || !id || !/^[a-zA-Z0-9_-]{16,96}$/.test(id)) return;
  if (!/^#[a-zA-Z0-9_-]{43}$/.test(url.hash)) return;
  try {
    sessionStorage.setItem('cf:ticket:' + id, url.hash.slice(1));
    sessionStorage.removeItem('cf:invite:' + id);
  } finally {
    history.replaceState(null, '', url.pathname + url.search);
  }
})();`;
