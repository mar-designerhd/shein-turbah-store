import { useEffect, useState } from 'react';

// واجهة مؤقتة للمرحلة 1: تثبت أن البناء والتقديم وربط الـAPI يعمل.
// الواجهة الكاملة (بشكل قافلة) يبنيها الدور 2 على العقد في docs/API.md.

export default function App() {
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/settings')
      .then((r) => {
        if (!r.ok) throw new Error('bad status');
        return r.json();
      })
      .then((data) => { if (alive) setSettings(data.settings); })
      .catch(() => { if (alive) setError('تعذر الاتصال بالخادم. حدّث الصفحة بعد قليل.'); });
    return () => { alive = false; };
  }, []);

  return (
    <div className="page">
      <header className="header">
        <span className="tag">للتخفيضات</span>
        <h1 className="logo">
          <span className="red">شي</span> <span className="black">إن</span> <span className="small">التربة</span>
        </h1>
      </header>
      <main className="main">
        {error && <p className="error" role="alert">{error}</p>}
        {!error && !settings && <p className="loading">جار التحميل...</p>}
        {settings && (
          <>
            {settings.announcement_text && <p className="announce">{settings.announcement_text}</p>}
            <p className="soon">واجهة المتجر قيد البناء الآن.</p>
            <p className="hint">النسخة الأولى من الخادم جاهزة؛ التصفح والطلب قريباً بإذن الله.</p>
            {settings.address && <p className="meta">{settings.address}</p>}
            {settings.working_hours && <p className="meta">{settings.working_hours}</p>}
          </>
        )}
      </main>
    </div>
  );
}
