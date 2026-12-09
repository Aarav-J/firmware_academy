import React from 'react';
import ReactDOM from 'react-dom/client';
import LearningApp from './learning/LearningApp';
import './styles.css';

const ReviewGallery = import.meta.env.DEV ? React.lazy(() => import('./learning/ReviewGallery')) : null;

function Root() {
  const [hash, setHash] = React.useState(location.hash);
  React.useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  if (ReviewGallery && /^#\/review(?:\/|$)/.test(hash)) return <React.Suspense fallback={<p>Loading curriculum review…</p>}><ReviewGallery /></React.Suspense>;
  return <LearningApp />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><Root /></React.StrictMode>,
);
