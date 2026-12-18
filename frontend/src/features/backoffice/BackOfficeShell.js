import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useBackOfficeAuth } from './BackOfficeAuthContext';
import CheckinNotificationBell from './CheckinNotificationBell';
import './BackOfficeShell.css';

function Icon({ type }) {
  const paths = {
    dashboard: <><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
    bookings: <><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><path d="M8 2v4M16 2v4M4 9h16M8 13h3M13 13h3M8 17h3"/></>,
    customers: <><circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/></>,
    service: <><path d="M3 13v-2a9 9 0 0 1 18 0v2M3 12h3v6H4a1 1 0 0 1-1-1zM21 12h-3v6h2a1 1 0 0 0 1-1zM18 18c0 3-3 3-6 3"/></>,
    ticket: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h5M7 13h8M16 5v3M16 16v3"/></>,
    refund: <><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M12 15h5m-5 0 2-2m-2 2 2 2"/></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></>,
    payments: <><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21h-4v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3v-4h.1A1.7 1.7 0 0 0 4.7 8.5a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3h4v.1a1.7 1.7 0 0 0 1.1 1.6 1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9c.14.36.36.7.6 1 .28.33.67.52 1.1.53h.1v4h-.1a1.7 1.7 0 0 0-1.7.47Z"/></>
  };
  return <svg className="backoffice-nav-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[type]}</svg>;
}

const navItems = [
  { label: 'Dashboard', href: '/admin', icon: 'dashboard', permissions: ['dashboard.view'] },
  { label: 'Bookings', href: '/admin/bookings', icon: 'bookings', permissions: ['bookings.flights.view','bookings.hotels.view','bookings.cars.view'] },
  { label: 'Customers', href: '/admin/customers', icon: 'customers', permissions: ['crm.customers.view'] },
  { label: 'Customer Service', href: '/admin/customer-service', icon: 'service', permissions: ['*'], children: [
    ...(process.env.REACT_APP_INDEPENDENT_TICKETS_ENABLED === 'true' ? [{ title: 'E-Ticket Generator', href: '/admin/customer-service/e-ticket', icon: 'ticket' }] : []),
    { title: 'Travel Reminders', href: '/admin/customer-service/travel-reminders', icon: 'mail' },
    { title: 'Feedback Email', href: '/admin/customer-service/feedback-email', icon: 'mail' },
    { title: 'Refund Email', href: '/admin/customer-service/refund-email', icon: 'refund' },
    { title: 'Manual Email Sender', href: '/admin/customer-service/manual-email', icon: 'mail' },
    { title: 'Announcements', href: '/admin/customer-service/announcements', icon: 'mail' }
  ] },
  { label: 'Payments', href: '/admin/payments', icon: 'payments', permissions: ['payments.view','authorization.view'] },
  { label: 'Settings', href: '/admin/settings', icon: 'settings', permissions: ['admin.settings','team.view','admin.integrations'] }
];

function readAppearance(key, fallback) {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}
function saveAppearance(key, value) {
  try { localStorage.setItem(key, value); } catch { /* appearance is optional */ }
}

export default function BackOfficeShell({ children }) {
  const { profile, hasPermission, logout } = useBackOfficeAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const contentScroller = useRef(null);
  const searchRef = useRef(null);
  const commandRef = useRef(null);
  const [commandQuery, setCommandQuery] = useState('');
  const [ambient, setAmbient] = useState(() => readAppearance('ft-admin-ambient', 'true') !== 'false');
  const [theme, setTheme] = useState(() => {
    const value = readAppearance('ft-admin-theme', 'light');
    return ['light','dark','system'].includes(value) ? value : 'light';
  });
  const [collapsed, setCollapsed] = useState(() => readAppearance('ft-admin-collapsed', 'false') === 'true');
  useEffect(() => { saveAppearance('ft-admin-theme', theme); }, [theme]);
  useEffect(() => { saveAppearance('ft-admin-collapsed', String(collapsed)); }, [collapsed]);
  useEffect(() => { saveAppearance('ft-admin-ambient', String(ambient)); }, [ambient]);
  useEffect(() => {
    const shortcut = event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        const dialog = commandRef.current;
        if (dialog?.showModal) { event.preventDefault(); if (!dialog.open) { setCommandQuery(''); dialog.showModal(); dialog.querySelector('input')?.focus(); } }
        else if (searchRef.current && searchRef.current.offsetParent !== null) { event.preventDefault(); searchRef.current.focus(); }
      }
      if (event.key === 'Escape') { setOpen(false); setAccountOpen(false); }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  useLayoutEffect(() => {
    const scroller = contentScroller.current;
    if (!scroller) return;
    scroller.scrollTop = 0;
    const content = scroller.firstElementChild;
    if (content?.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const animation = content.animate([{ opacity: .78 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
      return () => animation.cancel();
    }
  }, [location.pathname]);
  const [serviceExpanded, setServiceExpanded] = useState(true);
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [search, setSearch] = useState('');
  const visibleItems = useMemo(() => navItems.filter(item => !profile?.employeePilot && item.permissions.some(hasPermission)), [hasPermission,profile?.employeePilot]);
  const coreTheme = ['/admin','/admin/bookings/new','/admin/customers','/admin/settings'].includes(location.pathname.replace(/\/$/, ''));
  const commands = [
    ...(profile?.employeeWorkspaceEnabled && hasPermission('employee.workspace') ? [{ label:'Employee Workspace', href:'/admin/employee-workspace', icon:'bookings' }] : []),
    ...visibleItems.flatMap(item => item.children ? item.children.map(child => ({ label:child.title, href:child.href, icon:child.icon })) : [item]),
    ...(!profile?.employeePilot && ['bookings.flights.create','bookings.hotels.create','bookings.cars.create'].some(hasPermission) ? [{ label:'New booking', href:'/admin/bookings/new', icon:'bookings' }] : [])
  ];
  const canSearch = !profile?.employeePilot && ['bookings.flights.view','bookings.hotels.view','bookings.cars.view'].some(hasPermission);
  const matchingCommands = commands.filter(item => item.label.toLowerCase().includes(commandQuery.trim().toLowerCase()));
  const openCommand = () => { const dialog = commandRef.current; if (dialog?.showModal && !dialog.open) { setCommandQuery(''); dialog.showModal(); dialog.querySelector('input')?.focus(); } else if (!dialog?.showModal) searchRef.current?.focus(); };
  const goCommand = href => { commandRef.current?.close(); setOpen(false); navigate(href); };
  const displayName = profile?.name || profile?.roleName || profile?.role || profile?.email || 'Admin';
  const secondary = profile?.roleName || profile?.role || profile?.email || 'FareTransit';
  const initials = String(displayName).split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'FT';

  const submitSearch = event => {
    event.preventDefault();
    const q = search.trim();
    if (contentScroller.current) contentScroller.current.scrollTop = 0;
    navigate(q ? `/admin/bookings?q=${encodeURIComponent(q)}` : '/admin/bookings');
    setOpen(false);
  };

  return <div className={`backoffice-shell${collapsed ? ' signature-collapsed' : ''}`} data-signature-theme={theme} data-signature-ambient={ambient ? "on" : "off"}>
    {open && <button className="backoffice-overlay" aria-label="Close navigation" onClick={() => setOpen(false)} />}
    <aside className={`backoffice-sidebar ${open ? 'is-open' : ''}`}>
      <NavLink to="/admin" end className="backoffice-brand" onClick={() => setOpen(false)} aria-label="FareTransit Admin Home">
        <span className="backoffice-brand-mark">FT</span>
        <span className="backoffice-brand-copy"><strong>FareTransit</strong><small>Signature · Admin</small></span>
      </NavLink>
      <nav aria-label="Admin navigation">
        {profile?.employeeWorkspaceEnabled && hasPermission("employee.workspace") && <NavLink title="Employee Workspace" to="/admin/employee-workspace" onClick={() => setOpen(false)}><Icon type="bookings"/><span>Employee Workspace</span></NavLink>}
        {visibleItems.map(item => item.children ? <div className="backoffice-nav-group" key={item.href}>
          <button type="button" className={'backoffice-nav-group-toggle'+(location.pathname.startsWith(item.href+'/')?' current':'')} title={item.label} aria-expanded={serviceExpanded} aria-controls="customer-service-nav" onClick={() => setServiceExpanded(value => !value)}><Icon type={item.icon}/><span>{item.label}</span><span className="backoffice-nav-chevron" aria-hidden="true">{serviceExpanded?'⌄':'›'}</span></button>
          {serviceExpanded && <div className="backoffice-nav-children" id="customer-service-nav">{item.children.map(child => <NavLink title={child.title} key={child.href} to={child.href} onClick={() => setOpen(false)} className={({isActive})=>isActive?'active':''}><Icon type={child.icon}/><span>{child.title}</span></NavLink>)}</div>}
        </div> : <NavLink title={item.label} key={item.href} to={item.href} end={item.href === '/admin'} onClick={() => setOpen(false)} className={({ isActive }) => isActive ? 'active' : ''}><Icon type={item.icon} /><span>{item.label}</span></NavLink>)}
      </nav>
      <div className="backoffice-sidebar-foot">
        <div className="backoffice-mini-avatar">{initials}</div>
        <div><strong>{displayName}</strong><span>{secondary}</span></div>
      </div>
    </aside>

    <section className="backoffice-main">
      <header className="backoffice-topbar">
        <button className="backoffice-menu" type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} aria-label="Toggle admin navigation"><span></span><span></span><span></span></button>
        <button type="button" className="signature-collapse" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed} onClick={() => setCollapsed(v => !v)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg></button>
        <button type="button" className="signature-command-trigger" aria-label="Open command palette" title="Quick navigation (Ctrl / Cmd + K)" onClick={openCommand}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg></button>
        {!profile?.employeePilot && <form className="backoffice-global-search" onSubmit={submitSearch}><span aria-hidden="true">⌕</span><input ref={searchRef} value={search} onChange={event => setSearch(event.target.value)} placeholder="Search bookings, customers, references…" aria-label="Search admin" /></form>}
        {!profile?.employeePilot && <button className="backoffice-create" type="button" onClick={() => navigate('/admin/bookings/new')}>+ New Booking</button>}
        {hasPermission('bookings.flights.view') && <CheckinNotificationBell/>}
        <label className="signature-theme-control" title="Appearance"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M20.9 13.4A9 9 0 0 1 10.6 3.1 9 9 0 1 0 20.9 13.4Z"/></svg><select aria-label="CRM appearance" value={theme} onChange={event => setTheme(event.target.value)}><option value="light">Ivory</option><option value="dark">Midnight</option><option value="system">System</option></select></label>
        <div className="backoffice-account">
          <button className="backoffice-account-button" type="button" onClick={() => setAccountOpen(value => !value)} aria-expanded={accountOpen} aria-label="Open account menu"><span>{initials}</span><b>{displayName}</b><i>⌄</i></button>
          {accountOpen && <div className="backoffice-account-menu">
            <div className="backoffice-account-meta"><strong>{displayName}</strong><span>{secondary}</span></div>
            <a href="/" target="_blank" rel="noreferrer">View Website <span>↗</span></a>
            {!profile?.employeePilot && <button type="button" onClick={() => { setAccountOpen(false); navigate('/admin/settings'); }}>Settings</button>}
            <button type="button" aria-pressed={ambient} onClick={() => setAmbient(v => !v)}>Ambient lighting <span>{ambient ? "On" : "Off"}</span></button>
            <button type="button" className="danger" onClick={logout}>Logout</button>
          </div>}
        </div>
      </header>
      <div className="backoffice-scroll" ref={contentScroller} role="region" aria-label="Admin page content" tabIndex={0}><div className={`backoffice-content${coreTheme ? "" : " signature-legacy-content"}`}>{children}</div></div>
    </section>
    <dialog ref={commandRef} className="signature-command" aria-labelledby="signature-command-title" onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="signature-command-body">
        <div className="signature-command-heading"><h2 id="signature-command-title">Quick navigation</h2><button type="button" className="signature-command-close" aria-label="Close quick navigation" onClick={() => commandRef.current?.close()}>×</button></div>
        <form onSubmit={event => { event.preventDefault(); if (matchingCommands.length) goCommand(matchingCommands[0].href); else if (canSearch && commandQuery.trim()) goCommand('/admin/bookings?q='+encodeURIComponent(commandQuery.trim())); }}>
          <input type="search" value={commandQuery} onChange={event => setCommandQuery(event.target.value)} placeholder="Find a page or booking reference…" aria-label="Search quick navigation" />
        </form>
        <div className="signature-command-list">
          {matchingCommands.map(item => <button type="button" key={item.href} onClick={() => goCommand(item.href)}><Icon type={item.icon}/><span>{item.label}</span><span aria-hidden="true">↗</span></button>)}
          {canSearch && commandQuery.trim() && <button type="button" onClick={() => goCommand('/admin/bookings?q='+encodeURIComponent(commandQuery.trim()))}><Icon type="bookings"/><span>Search bookings for “{commandQuery.trim()}”</span><span aria-hidden="true">↗</span></button>}
          {!matchingCommands.length && (!canSearch || !commandQuery.trim()) && <p>No matching destinations.</p>}
        </div>
        <p className="signature-command-hint">Enter to open the first result · Esc to close</p>
      </div>
    </dialog>
  </div>;
}
