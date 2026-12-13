import { Mail, User } from 'lucide-react'; import React, { useState, useEffect } from 'react'; import { signInWithGoogle } from './firebaseClient';  const COUNTRIES = [
  {
    "code": "AF",
    "label": "Afghanistan"
  },
  {
    "code": "AX",
    "label": "Ã…land Islands"
  },
  {
    "code": "AL",
    "label": "Albania"
  },
  {
    "code": "DZ",
    "label": "Algeria"
  },
  {
    "code": "AS",
    "label": "American Samoa"
  },
  {
    "code": "AD",
    "label": "Andorra"
  },
  {
    "code": "AO",
    "label": "Angola"
  },
  {
    "code": "AI",
    "label": "Anguilla"
  },
  {
    "code": "AQ",
    "label": "Antarctica"
  },
  {
    "code": "AG",
    "label": "Antigua & Barbuda"
  },
  {
    "code": "AR",
    "label": "Argentina"
  },
  {
    "code": "AM",
    "label": "Armenia"
  },
  {
    "code": "AW",
    "label": "Aruba"
  },
  {
    "code": "AC",
    "label": "Ascension Island"
  },
  {
    "code": "AU",
    "label": "Australia"
  },
  {
    "code": "AT",
    "label": "Austria"
  },
  {
    "code": "AZ",
    "label": "Azerbaijan"
  },
  {
    "code": "BS",
    "label": "Bahamas"
  },
  {
    "code": "BH",
    "label": "Bahrain"
  },
  {
    "code": "BD",
    "label": "Bangladesh"
  },
  {
    "code": "BB",
    "label": "Barbados"
  },
  {
    "code": "BY",
    "label": "Belarus"
  },
  {
    "code": "BE",
    "label": "Belgium"
  },
  {
    "code": "BZ",
    "label": "Belize"
  },
  {
    "code": "BJ",
    "label": "Benin"
  },
  {
    "code": "BM",
    "label": "Bermuda"
  },
  {
    "code": "BT",
    "label": "Bhutan"
  },
  {
    "code": "BO",
    "label": "Bolivia"
  },
  {
    "code": "BA",
    "label": "Bosnia & Herzegovina"
  },
  {
    "code": "BW",
    "label": "Botswana"
  },
  {
    "code": "BV",
    "label": "Bouvet Island"
  },
  {
    "code": "BR",
    "label": "Brazil"
  },
  {
    "code": "IO",
    "label": "British Indian Ocean Territory"
  },
  {
    "code": "VG",
    "label": "British Virgin Islands"
  },
  {
    "code": "BN",
    "label": "Brunei"
  },
  {
    "code": "BG",
    "label": "Bulgaria"
  },
  {
    "code": "BF",
    "label": "Burkina Faso"
  },
  {
    "code": "BI",
    "label": "Burundi"
  },
  {
    "code": "KH",
    "label": "Cambodia"
  },
  {
    "code": "CM",
    "label": "Cameroon"
  },
  {
    "code": "CA",
    "label": "Canada"
  },
  {
    "code": "IC",
    "label": "Canary Islands"
  },
  {
    "code": "CV",
    "label": "Cape Verde"
  },
  {
    "code": "BQ",
    "label": "Caribbean Netherlands"
  },
  {
    "code": "KY",
    "label": "Cayman Islands"
  },
  {
    "code": "CF",
    "label": "Central African Republic"
  },
  {
    "code": "EA",
    "label": "Ceuta & Melilla"
  },
  {
    "code": "TD",
    "label": "Chad"
  },
  {
    "code": "CL",
    "label": "Chile"
  },
  {
    "code": "CN",
    "label": "China"
  },
  {
    "code": "CX",
    "label": "Christmas Island"
  },
  {
    "code": "CP",
    "label": "Clipperton Island"
  },
  {
    "code": "CC",
    "label": "Cocos (Keeling) Islands"
  },
  {
    "code": "CO",
    "label": "Colombia"
  },
  {
    "code": "KM",
    "label": "Comoros"
  },
  {
    "code": "CG",
    "label": "Congo - Brazzaville"
  },
  {
    "code": "CD",
    "label": "Congo - Kinshasa"
  },
  {
    "code": "CK",
    "label": "Cook Islands"
  },
  {
    "code": "CR",
    "label": "Costa Rica"
  },
  {
    "code": "CI",
    "label": "CÃ´te dâ€™Ivoire"
  },
  {
    "code": "HR",
    "label": "Croatia"
  },
  {
    "code": "CU",
    "label": "Cuba"
  },
  {
    "code": "AN",
    "label": "CuraÃ§ao"
  },
  {
    "code": "CY",
    "label": "Cyprus"
  },
  {
    "code": "CZ",
    "label": "Czechia"
  },
  {
    "code": "DK",
    "label": "Denmark"
  },
  {
    "code": "DG",
    "label": "Diego Garcia"
  },
  {
    "code": "DJ",
    "label": "Djibouti"
  },
  {
    "code": "DM",
    "label": "Dominica"
  },
  {
    "code": "DO",
    "label": "Dominican Republic"
  },
  {
    "code": "EC",
    "label": "Ecuador"
  },
  {
    "code": "EG",
    "label": "Egypt"
  },
  {
    "code": "SV",
    "label": "El Salvador"
  },
  {
    "code": "GQ",
    "label": "Equatorial Guinea"
  },
  {
    "code": "ER",
    "label": "Eritrea"
  },
  {
    "code": "EE",
    "label": "Estonia"
  },
  {
    "code": "SZ",
    "label": "Eswatini"
  },
  {
    "code": "ET",
    "label": "Ethiopia"
  },
  {
    "code": "FK",
    "label": "Falkland Islands"
  },
  {
    "code": "FO",
    "label": "Faroe Islands"
  },
  {
    "code": "FJ",
    "label": "Fiji"
  },
  {
    "code": "FI",
    "label": "Finland"
  },
  {
    "code": "FR",
    "label": "France"
  },
  {
    "code": "GF",
    "label": "French Guiana"
  },
  {
    "code": "PF",
    "label": "French Polynesia"
  },
  {
    "code": "TF",
    "label": "French Southern Territories"
  },
  {
    "code": "GA",
    "label": "Gabon"
  },
  {
    "code": "GM",
    "label": "Gambia"
  },
  {
    "code": "GE",
    "label": "Georgia"
  },
  {
    "code": "DD",
    "label": "Germany"
  },
  {
    "code": "GH",
    "label": "Ghana"
  },
  {
    "code": "GI",
    "label": "Gibraltar"
  },
  {
    "code": "GR",
    "label": "Greece"
  },
  {
    "code": "GL",
    "label": "Greenland"
  },
  {
    "code": "GD",
    "label": "Grenada"
  },
  {
    "code": "GP",
    "label": "Guadeloupe"
  },
  {
    "code": "GU",
    "label": "Guam"
  },
  {
    "code": "GT",
    "label": "Guatemala"
  },
  {
    "code": "GG",
    "label": "Guernsey"
  },
  {
    "code": "GN",
    "label": "Guinea"
  },
  {
    "code": "GW",
    "label": "Guinea-Bissau"
  },
  {
    "code": "GY",
    "label": "Guyana"
  },
  {
    "code": "HT",
    "label": "Haiti"
  },
  {
    "code": "HM",
    "label": "Heard & McDonald Islands"
  },
  {
    "code": "HN",
    "label": "Honduras"
  },
  {
    "code": "HK",
    "label": "Hong Kong SAR China"
  },
  {
    "code": "HU",
    "label": "Hungary"
  },
  {
    "code": "IS",
    "label": "Iceland"
  },
  {
    "code": "IN",
    "label": "India"
  },
  {
    "code": "ID",
    "label": "Indonesia"
  },
  {
    "code": "IR",
    "label": "Iran"
  },
  {
    "code": "IQ",
    "label": "Iraq"
  },
  {
    "code": "IE",
    "label": "Ireland"
  },
  {
    "code": "IM",
    "label": "Isle of Man"
  },
  {
    "code": "IL",
    "label": "Israel"
  },
  {
    "code": "IT",
    "label": "Italy"
  },
  {
    "code": "JM",
    "label": "Jamaica"
  },
  {
    "code": "JP",
    "label": "Japan"
  },
  {
    "code": "JE",
    "label": "Jersey"
  },
  {
    "code": "JO",
    "label": "Jordan"
  },
  {
    "code": "KZ",
    "label": "Kazakhstan"
  },
  {
    "code": "KE",
    "label": "Kenya"
  },
  {
    "code": "KI",
    "label": "Kiribati"
  },
  {
    "code": "XK",
    "label": "Kosovo"
  },
  {
    "code": "KW",
    "label": "Kuwait"
  },
  {
    "code": "KG",
    "label": "Kyrgyzstan"
  },
  {
    "code": "LA",
    "label": "Laos"
  },
  {
    "code": "LV",
    "label": "Latvia"
  },
  {
    "code": "LB",
    "label": "Lebanon"
  },
  {
    "code": "LS",
    "label": "Lesotho"
  },
  {
    "code": "LR",
    "label": "Liberia"
  },
  {
    "code": "LY",
    "label": "Libya"
  },
  {
    "code": "LI",
    "label": "Liechtenstein"
  },
  {
    "code": "LT",
    "label": "Lithuania"
  },
  {
    "code": "LU",
    "label": "Luxembourg"
  },
  {
    "code": "MO",
    "label": "Macao SAR China"
  },
  {
    "code": "MG",
    "label": "Madagascar"
  },
  {
    "code": "MW",
    "label": "Malawi"
  },
  {
    "code": "MY",
    "label": "Malaysia"
  },
  {
    "code": "MV",
    "label": "Maldives"
  },
  {
    "code": "ML",
    "label": "Mali"
  },
  {
    "code": "MT",
    "label": "Malta"
  },
  {
    "code": "MH",
    "label": "Marshall Islands"
  },
  {
    "code": "MQ",
    "label": "Martinique"
  },
  {
    "code": "MR",
    "label": "Mauritania"
  },
  {
    "code": "MU",
    "label": "Mauritius"
  },
  {
    "code": "YT",
    "label": "Mayotte"
  },
  {
    "code": "MX",
    "label": "Mexico"
  },
  {
    "code": "FM",
    "label": "Micronesia"
  },
  {
    "code": "MD",
    "label": "Moldova"
  },
  {
    "code": "MC",
    "label": "Monaco"
  },
  {
    "code": "MN",
    "label": "Mongolia"
  },
  {
    "code": "ME",
    "label": "Montenegro"
  },
  {
    "code": "MS",
    "label": "Montserrat"
  },
  {
    "code": "MA",
    "label": "Morocco"
  },
  {
    "code": "MZ",
    "label": "Mozambique"
  },
  {
    "code": "BU",
    "label": "Myanmar (Burma)"
  },
  {
    "code": "NA",
    "label": "Namibia"
  },
  {
    "code": "NR",
    "label": "Nauru"
  },
  {
    "code": "NP",
    "label": "Nepal"
  },
  {
    "code": "NL",
    "label": "Netherlands"
  },
  {
    "code": "NC",
    "label": "New Caledonia"
  },
  {
    "code": "NZ",
    "label": "New Zealand"
  },
  {
    "code": "NI",
    "label": "Nicaragua"
  },
  {
    "code": "NE",
    "label": "Niger"
  },
  {
    "code": "NG",
    "label": "Nigeria"
  },
  {
    "code": "NU",
    "label": "Niue"
  },
  {
    "code": "NF",
    "label": "Norfolk Island"
  },
  {
    "code": "KP",
    "label": "North Korea"
  },
  {
    "code": "MK",
    "label": "North Macedonia"
  },
  {
    "code": "MP",
    "label": "Northern Mariana Islands"
  },
  {
    "code": "NO",
    "label": "Norway"
  },
  {
    "code": "OM",
    "label": "Oman"
  },
  {
    "code": "PK",
    "label": "Pakistan"
  },
  {
    "code": "PW",
    "label": "Palau"
  },
  {
    "code": "PS",
    "label": "Palestinian Territories"
  },
  {
    "code": "PA",
    "label": "Panama"
  },
  {
    "code": "PG",
    "label": "Papua New Guinea"
  },
  {
    "code": "PY",
    "label": "Paraguay"
  },
  {
    "code": "PE",
    "label": "Peru"
  },
  {
    "code": "PH",
    "label": "Philippines"
  },
  {
    "code": "PN",
    "label": "Pitcairn Islands"
  },
  {
    "code": "PL",
    "label": "Poland"
  },
  {
    "code": "PT",
    "label": "Portugal"
  },
  {
    "code": "PR",
    "label": "Puerto Rico"
  },
  {
    "code": "QA",
    "label": "Qatar"
  },
  {
    "code": "RE",
    "label": "RÃ©union"
  },
  {
    "code": "RO",
    "label": "Romania"
  },
  {
    "code": "RU",
    "label": "Russia"
  },
  {
    "code": "RW",
    "label": "Rwanda"
  },
  {
    "code": "WS",
    "label": "Samoa"
  },
  {
    "code": "SM",
    "label": "San Marino"
  },
  {
    "code": "ST",
    "label": "SÃ£o TomÃ© & PrÃ­ncipe"
  },
  {
    "code": "CQ",
    "label": "Sark"
  },
  {
    "code": "SA",
    "label": "Saudi Arabia"
  },
  {
    "code": "SN",
    "label": "Senegal"
  },
  {
    "code": "CS",
    "label": "Serbia"
  },
  {
    "code": "SC",
    "label": "Seychelles"
  },
  {
    "code": "SL",
    "label": "Sierra Leone"
  },
  {
    "code": "SG",
    "label": "Singapore"
  },
  {
    "code": "SX",
    "label": "Sint Maarten"
  },
  {
    "code": "SK",
    "label": "Slovakia"
  },
  {
    "code": "SI",
    "label": "Slovenia"
  },
  {
    "code": "SB",
    "label": "Solomon Islands"
  },
  {
    "code": "SO",
    "label": "Somalia"
  },
  {
    "code": "ZA",
    "label": "South Africa"
  },
  {
    "code": "GS",
    "label": "South Georgia & South Sandwich Islands"
  },
  {
    "code": "KR",
    "label": "South Korea"
  },
  {
    "code": "SS",
    "label": "South Sudan"
  },
  {
    "code": "ES",
    "label": "Spain"
  },
  {
    "code": "LK",
    "label": "Sri Lanka"
  },
  {
    "code": "BL",
    "label": "St. BarthÃ©lemy"
  },
  {
    "code": "SH",
    "label": "St. Helena"
  },
  {
    "code": "KN",
    "label": "St. Kitts & Nevis"
  },
  {
    "code": "LC",
    "label": "St. Lucia"
  },
  {
    "code": "MF",
    "label": "St. Martin"
  },
  {
    "code": "PM",
    "label": "St. Pierre & Miquelon"
  },
  {
    "code": "VC",
    "label": "St. Vincent & Grenadines"
  },
  {
    "code": "SD",
    "label": "Sudan"
  },
  {
    "code": "SR",
    "label": "Suriname"
  },
  {
    "code": "SJ",
    "label": "Svalbard & Jan Mayen"
  },
  {
    "code": "SE",
    "label": "Sweden"
  },
  {
    "code": "CH",
    "label": "Switzerland"
  },
  {
    "code": "SY",
    "label": "Syria"
  },
  {
    "code": "TW",
    "label": "Taiwan"
  },
  {
    "code": "TJ",
    "label": "Tajikistan"
  },
  {
    "code": "TZ",
    "label": "Tanzania"
  },
  {
    "code": "TH",
    "label": "Thailand"
  },
  {
    "code": "TL",
    "label": "Timor-Leste"
  },
  {
    "code": "TG",
    "label": "Togo"
  },
  {
    "code": "TK",
    "label": "Tokelau"
  },
  {
    "code": "TO",
    "label": "Tonga"
  },
  {
    "code": "TT",
    "label": "Trinidad & Tobago"
  },
  {
    "code": "TA",
    "label": "Tristan da Cunha"
  },
  {
    "code": "TN",
    "label": "Tunisia"
  },
  {
    "code": "TR",
    "label": "TÃ¼rkiye"
  },
  {
    "code": "TM",
    "label": "Turkmenistan"
  },
  {
    "code": "TC",
    "label": "Turks & Caicos Islands"
  },
  {
    "code": "TV",
    "label": "Tuvalu"
  },
  {
    "code": "UM",
    "label": "U.S. Outlying Islands"
  },
  {
    "code": "VI",
    "label": "U.S. Virgin Islands"
  },
  {
    "code": "UG",
    "label": "Uganda"
  },
  {
    "code": "UA",
    "label": "Ukraine"
  },
  {
    "code": "AE",
    "label": "United Arab Emirates"
  },
  {
    "code": "GB",
    "label": "United Kingdom"
  },
  {
    "code": "US",
    "label": "United States"
  },
  {
    "code": "UY",
    "label": "Uruguay"
  },
  {
    "code": "UZ",
    "label": "Uzbekistan"
  },
  {
    "code": "NH",
    "label": "Vanuatu"
  },
  {
    "code": "VA",
    "label": "Vatican City"
  },
  {
    "code": "VE",
    "label": "Venezuela"
  },
  {
    "code": "VD",
    "label": "Vietnam"
  },
  {
    "code": "WF",
    "label": "Wallis & Futuna"
  },
  {
    "code": "EH",
    "label": "Western Sahara"
  },
  {
    "code": "YD",
    "label": "Yemen"
  },
  {
    "code": "ZM",
    "label": "Zambia"
  },
  {
    "code": "RH",
    "label": "Zimbabwe"
  },
  {
    "code": "OT",
    "label": "Other"
  }
];  const CHESS_LEVELS = [   { label: 'Novice', elo: 400 },   { label: 'Beginner', elo: 800 },   { label: 'Intermediate', elo: 1200 },   { label: 'Advanced', elo: 1600 },   { label: 'Master', elo: 2000 }, ];  async function parseJsonSafe(res) {   const text = await res.text();   try {     return JSON.parse(text);   } catch {     if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {       throw new Error('Multiplayer / Auth API server is not configured or reachable for this hosting URL.');     }     throw new Error(text || 'Invalid server response.');   } }  export function AuthModals({ apiBase, step, onClose, onSessionReady, onGuestContinue, onLogout, onDeleteAccount, initialPlayer }) {   const [view, setView] = useState(step || 'required');   const [emailMode, setEmailMode] = useState('login');   const [email, setEmail] = useState('');   const [password, setPassword] = useState('');   const [username, setUsername] = useState('');   const [country, setCountry] = useState('India');   const [levelIdx, setLevelIdx] = useState(1);   const [busy, setBusy] = useState(false);   const [error, setError] = useState('');   const [pendingSession, setPendingSession] = useState(null); useEffect(() => { if (step) setView(step); }, [step]);     if (!step) return null;      const handleSocial = async (providerFn) => {     setBusy(true); setError('');     try {       if (!apiBase) throw new Error('The multiplayer authentication server is not configured. Please try again later.');
      const cred = await providerFn();
      const idToken = await cred.user.getIdToken(true);
      const res = await fetch(`${apiBase}/api/auth/firebase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(data.error || 'Google sign-in could not be verified by the Chess Knockz server.');
      if (data.isNew) {         setPendingSession(data);         setUsername(data.player?.name || 'Player');         setView('profile');       } else {         onSessionReady(data);         onClose();       }     } catch (err) {       setError(err.message || 'Sign-in cancelled.');     } finally {       setBusy(false);     }   };    const handleEmailSubmit = async (e) => {     e.preventDefault();     setBusy(true); setError('');     try {       const endpoint = emailMode === 'register' ? '/api/auth/register' : '/api/auth/login';       const body = emailMode === 'register'         ? { email, password, name: username || email.split('@')[0], country, chessLevel: 'Beginner', elo: 750 }         : { email, password };       const res = await fetch(`${apiBase}${endpoint}`, {         method: 'POST',         headers: { 'Content-Type': 'application/json' },         body: JSON.stringify(body),       });       const data = await parseJsonSafe(res);       if (!res.ok) throw new Error(data.error || 'Authentication failed.');       if (emailMode === 'register') {         setPendingSession(data);         setView('profile');       } else {         onSessionReady(data);         onClose();       }     } catch (err) {       setError(err.message);     } finally {       setBusy(false);     }   };    const handleProfileSave = async (e) => {     e.preventDefault();     setBusy(true); setError('');     try {       const level = CHESS_LEVELS[levelIdx];       const token = pendingSession?.token;       if (token) {         const res = await fetch(`${apiBase}/api/me`, {           method: 'PATCH',           headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },           body: JSON.stringify({ name: username, country, chessLevel: 'Beginner', elo: 750 }),         });         const updated = await parseJsonSafe(res);         if (!res.ok) throw new Error(updated.error || 'Could not save profile.');         onSessionReady({ ...pendingSession, player: updated.player });       }       onClose();     } catch (err) {       setError(err.message);     } finally {       setBusy(false);     }   };  const handleDeleteClick = async () => {
    if (!onDeleteAccount) return;
    if (!window.confirm('Delete your account and remove all saved profile details? This cannot be undone.')) return;
    setBusy(true); setError('');
    try {
      await onDeleteAccount();
      onClose();
    } catch (err) {
      setError(err.message || 'Could not delete account.');
    } finally {
      setBusy(false);
    }
  };

    const handleLogoutClick = async () => {     setBusy(true); setError('');     try {       await onLogout?.();       onClose();     } catch (err) {       setError(err.message || 'Could not log out.');     } finally {       setBusy(false);     }   };    const cardStyle = { position: 'fixed', inset: 0, height: '100dvh', minHeight: 0, zIndex: 20000, background: 'rgba(6, 12, 24, 0.86)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'max(14px, env(safe-area-inset-top, 0px)) 14px max(14px, env(safe-area-inset-bottom, 0px))', boxSizing: 'border-box', overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain' };   const boxStyle = { width: '100%', maxWidth: 380, maxHeight: 'calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 28px)', minHeight: 0, flexShrink: 0, margin: 'auto', overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', scrollPaddingBlock: '18px', background: '#f2f6fb', color: '#1b2a41', borderRadius: 20, padding: '18px', boxShadow: '0 20px 50px rgba(0,0,0,0.45)', textAlign: 'center', fontFamily: 'inherit', boxSizing: 'border-box' };   const btnBase = {     width: '100%', padding: '12px 16px', borderRadius: 10, border: 'none',     fontWeight: 600, fontSize: 15, cursor: 'pointer', marginBottom: 10,   };    return (     <div
      data-auth-overlay="true"
      style={cardStyle}
      onFocusCapture={(event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement) || !target.matches('input, textarea, select, [contenteditable="true"]')) return;
        [220, 480].forEach((delay) => window.setTimeout(() => {
          if (!target.isConnected || document.activeElement !== target) return;
          target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        }, delay));
      }}
    >       <div style={boxStyle}>         {view === 'required' && (           <>             <h2 style={{ margin: '0 0 10px' }}>Login required</h2>             <p style={{ fontSize: 14, color: '#516075', marginBottom: 18 }}>               You can log in using your Google account, email address, or use an anonymous Guest account.             </p>             <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginBottom: 20 }}>               <button disabled={busy} onClick={() => handleSocial(signInWithGoogle)} style={{ width: 44, height: 44, borderRadius: '50%', border: '1px solid #cbd5e1', background: '#fff', color: '#4285f4', fontWeight: 800, fontSize: 16, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', lineHeight: 0, padding: 0, cursor: 'pointer' }}>G</button>               <button type="button" aria-label="Continue with Email" disabled={busy} onClick={() => { setEmailMode('login'); setView('email'); }} style={{ width: 44, height: 44, borderRadius: '50%', border: '1px solid #cbd5e1', background: '#fff', color: '#c60c18', display: 'inline-flex', justifyContent: 'center', lineHeight: 0, padding: 0, alignItems: 'center', cursor: 'pointer' }}><Mail size={18} strokeWidth={2.2} /></button>               <button type="button" aria-label="Continue as Guest" disabled={busy} onClick={() => { onGuestContinue?.(); onClose(); }} style={{ width: 44, height: 44, borderRadius: '50%', border: '1px solid #cbd5e1', background: '#fff', color: '#b45309', display: 'inline-flex', justifyContent: 'center', lineHeight: 0, padding: 0, alignItems: 'center', cursor: 'pointer' }}><User size={18} strokeWidth={2.2} /></button>             </div>             <div style={{ display: 'flex', gap: 10 }}>               <button onClick={() => { setView('signin'); setEmailMode('login'); setError(''); onClose?.(); }} style={{ ...btnBase, background: 'transparent', color: '#2b4c7e' }}>Cancel</button>               <button onClick={() => { setView('signin'); setEmailMode('login'); setError(''); }} style={{ ...btnBase, background: '#355c8a', color: '#fff', borderRadius: 999 }}>Login</button>             </div>             <hr style={{ margin: '14px 0', border: 'none', borderTop: '1px solid #d9e2ec' }} />             <div style={{ fontSize: 13, color: '#516075' }}>Don&apos;t have an account?</div>             <button onClick={() => { setEmailMode('register'); if (username === 'Guest Player' || username === 'Guest') setUsername(''); setView('email'); }} style={{ background: 'none', border: 'none', color: '#2b4c7e', fontWeight: 700, marginTop: 4, cursor: 'pointer' }}>Sign Up</button>           </>         )}          {view === 'signin' && (           <>             <h2 style={{ margin: '0 0 18px' }}>Sign In</h2>             <button type="button" disabled={busy} onClick={() => handleSocial(signInWithGoogle)} style={{ ...btnBase, background: '#fff', color: '#1f2937', border: '1px solid #d0d7de', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}><span style={{ fontWeight: 800, fontSize: 16, color: '#4285f4' }}>G</span><span>Continue with Google</span></button>             <button type="button" disabled={busy} onClick={() => { setEmailMode('login'); setView('email'); }} style={{ ...btnBase, background: '#c60c18', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}><Mail size={17} strokeWidth={2.2} /><span>Continue with Email</span></button>             <button type="button" disabled={busy} onClick={() => { onGuestContinue?.(); onClose(); }} style={{ ...btnBase, background: '#f5b400', color: '#1f2937', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}><User size={17} strokeWidth={2.2} /><span>Continue as Guest</span></button>             <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #e2e8f0', textAlign: 'center' }}>               <div style={{ fontSize: 13, color: '#64748b' }}>Don't have an account?</div>               <button type="button" onClick={() => { setEmailMode('register'); if (username === 'Guest Player' || username === 'Guest') setUsername(''); setView('email'); }} style={{ background: 'none', border: 'none', color: '#2b4c7e', fontWeight: 700, fontSize: 15, marginTop: 4, cursor: 'pointer' }}>Sign Up</button>             </div>             <button onClick={() => { setView('signin'); setEmailMode('login'); setError(''); onClose?.(); }} style={{ background: 'none', border: 'none', color: '#516075', marginTop: 6, cursor: 'pointer' }}>Cancel</button>           </>         )}          {view === 'email' && (           <form onSubmit={handleEmailSubmit} style={{ textAlign: 'left' }}>             <h2 style={{ textAlign: 'center', margin: '0 0 14px' }}>{emailMode === 'register' ? 'Sign Up' : 'Email Login'}</h2>             {emailMode === 'register' && (               <>                 <input required minLength={2} maxLength={24} placeholder="Username" value={username} onChange={e => setUsername(e.target.value)} style={{ width: '100%', padding: 10, marginBottom: 10, borderRadius: 8, border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />                 <select value={country} onChange={e => setCountry(e.target.value)} style={{ width: '100%', padding: 10, marginBottom: 10, borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', boxSizing: 'border-box' }}>                   <option value="">Select Country</option>                   {COUNTRIES.map(c => <option key={c.code} value={c.label}>{c.label}</option>)}                 </select>                                </>             )}             <input required type="email" placeholder="Email address" value={email} onChange={e => setEmail(e.target.value)} style={{ width: '100%', padding: 10, marginBottom: 10, borderRadius: 8, border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />             <input required type="password" minLength={10} placeholder="Password (min 10 chars)" value={password} onChange={e => setPassword(e.target.value)} style={{ width: '100%', padding: 10, marginBottom: 14, borderRadius: 8, border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />             <button disabled={busy} type="submit" style={{ ...btnBase, background: '#355c8a', color: '#fff', borderRadius: 999 }}>               {busy ? 'Please wait...' : emailMode === 'register' ? 'Create Account' : 'Login'}             </button>             <button type="button" onClick={() => { setView('signin'); setEmailMode('login'); setError(''); }} style={{ ...btnBase, background: 'transparent', color: '#516075' }}>Back</button>           </form>         )}          {view === 'profile' && (           <form onSubmit={handleProfileSave} style={{ textAlign: 'left' }}>             <h2 style={{ textAlign: 'center', margin: '0 0 18px' }}>Player Profile</h2>             <label style={{ fontSize: 12, color: '#64748b' }}>Username</label>             <input required minLength={2} maxLength={24} value={username} onChange={e => setUsername(e.target.value)} style={{ width: '100%', padding: '8px 4px', marginBottom: 16, border: 'none', borderBottom: '1px solid #94a3b8', background: 'transparent', fontSize: 16, fontWeight: 600 }} />              <label style={{ fontSize: 12, color: '#64748b' }}>Country</label>             <select value={country} onChange={e => setCountry(e.target.value)} style={{ width: '100%', padding: '8px 4px', marginBottom: 20, border: 'none', borderBottom: '1px solid #94a3b8', background: 'transparent', fontSize: 15 }}>               {COUNTRIES.map(c => <option key={c.code} value={c.label}>{c.label}</option>)}             </select>              <label style={{ fontSize: 12, color: '#64748b' }}>Chess Level</label>             <div style={{ textAlign: 'center', margin: '8px 0' }}>               <div style={{ fontSize: 18, fontWeight: 700 }}>{CHESS_LEVELS[levelIdx].label}</div>               <div style={{ fontSize: 13, color: '#64748b' }}>ELO Level ~{CHESS_LEVELS[levelIdx].elo}</div>             </div>             <input type="range" min={0} max={CHESS_LEVELS.length - 1} step={1} value={levelIdx} onChange={e => setLevelIdx(Number(e.target.value))} style={{ width: '100%', marginBottom: 22 }} />              <button disabled={busy} type="submit" style={{ ...btnBase, background: '#355c8a', color: '#fff', borderRadius: 999 }}>               {busy ? 'Saving...' : 'Save'}             </button>             {onLogout && (               <button                 type="button"                 disabled={busy}                 onClick={handleLogoutClick}                 style={{ ...btnBase, background: '#e2e8f0', color: '#1b2a41', borderRadius: 999, marginTop: 2 }}               >                 Log out               </button>             )}           </form>         )}          {error && <div style={{ color: '#c60c18', fontSize: 13, marginTop: 8 }}>{error}</div>}       </div>     </div>   ); }
