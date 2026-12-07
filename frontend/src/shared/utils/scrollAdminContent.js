// Preserve legacy admin screens that render outside the unified shell.
export function scrollAdminContent(options = {top:0,behavior:'smooth'}) {
  const scroller=document.querySelector('.backoffice-scroll');
  if(scroller){
    if(typeof scroller.scrollTo==='function') scroller.scrollTo(options);
    else scroller.scrollTop=options.top??0;
    return;
  }
  window.scrollTo(options);
}
