(() => {
  const consentText = 'אני מאשר/ת שהשם או הכינוי והכיתה שלי יישמרו באתר ויישלחו לבעל האתר בהודעה פרטית בהרשמה הראשונה או כשאשנה פרטים.';
  const privacyText = 'השם/כינוי מופיע בלוח המובילים לכל מי שנכנס לאתר; הכיתה אינה מוצגת שם. בעל האתר יכול לראות את הפרטים ולנהל את האתר, לרבות הסרת כינויים פוגעניים. הודעות פרטיות נשמרות עד למחיקתן.';
  const consentLabel = document.querySelector('.consent span');
  const privacyNote = document.querySelector('#gate .public-note');
  if (consentLabel) consentLabel.textContent = consentText;
  if (privacyNote) privacyNote.textContent = privacyText;

  const originalEnterStudy = window.enterStudy;
  window.enterStudy = function () {
    const name = document.querySelector('#profileName').value.trim();
    const className = document.querySelector('#profileClass').value;
    const consent = document.querySelector('#shareConsent').checked;
    const identityKey = 'civicsTelegramIdentity_v1';
    const identity = JSON.stringify([name, className]);
    const shouldNotify = consent && Boolean(name || className) && localStorage.getItem(identityKey) !== identity;

    originalEnterStudy();

    if (!consent) {
      localStorage.removeItem(identityKey);
      return;
    }
    if (!shouldNotify) return;

    fetch('/api/telegram-notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, className, consent: true }),
    }).then(response => {
      if (!response.ok) throw new Error('notification failed');
      localStorage.setItem(identityKey, identity);
    }).catch(() => {
      if (typeof window.toast === 'function') window.toast('לא הצלחנו לשלוח הודעת עדכון. אפשר לנסות שוב דרך שינוי פרטים.');
    });
  };
})();
