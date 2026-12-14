/** @jest-environment jsdom */
import React from 'react';
import {MemoryRouter} from 'react-router-dom';
import {createRoot} from 'react-dom/client';
import {act,Simulate} from 'react-dom/test-utils';
import IndependentTicketPage,{parseJourney} from './IndependentTicketPage';
import {HistoryPagination,lastOffset} from './HistoryPagination';
jest.mock('../../shared/api/api',()=>({__esModule:true,default:{get:jest.fn(),post:jest.fn(),patch:jest.fn()},getApiErrorMessage:()=>''}));
jest.mock('../../shared/components/AirlineLogo',()=>()=>null);
jest.mock('./TicketHistory',()=>({__esModule:true,default:()=>null,TicketActivity:()=>null,RecentTickets:({onViewAll})=><section data-testid="recent-tickets"><button onClick={onViewAll}>View all tickets</button></section>}));
let host,root;
beforeEach(()=>{jest.spyOn(window,'confirm').mockReturnValue(true);global.IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);act(()=>root.render(<MemoryRouter><IndependentTicketPage/></MemoryRouter>));});
afterEach(()=>{window.confirm.mockRestore();act(()=>root.unmount());host.remove();delete global.IS_REACT_ACT_ENVIRONMENT;});
const button=label=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent.trim()===label);
const click=label=>act(()=>button(label).click());
test('New ticket immediately opens a blank flight manual editor and leaves booking import available',()=>{
 expect(host.querySelector('.it-editor')).toBeNull();
 click('+ New ticket');
 expect(host.querySelector('.it-editor')).not.toBeNull();
 expect(button('Flights').className).toBe('it-primary');
 expect(button('Manual Entry').className).toBe('it-primary');
 expect(button('With Booking ID')).toBeDefined();
 click('With Booking ID');
 expect(button('Fetch booking')).toBeDefined();
 click('+ New ticket');
 expect(host.querySelector('.it-editor')).not.toBeNull();
 expect(button('Manual Entry').className).toBe('it-primary');
 expect(button('Fetch booking')).toBeUndefined();
});
test('New ticket resets unsaved fields and closes GDS import',()=>{
 click('+ New ticket');
 const input=host.querySelector('.it-editor input:not([type=checkbox])');
 expect(input).not.toBeNull();
 act(()=>{input.value='Temporary entry';Simulate.change(input);});
 expect(input.value).toBe('Temporary entry');
 click('GDS Import');
 expect(host.querySelector('.it-modal')).not.toBeNull();
 click('+ New ticket');
 expect(host.querySelector('.it-modal')).toBeNull();
 expect(host.querySelector('.it-editor input:not([type=checkbox])').value).toBe('');
});

test('Canceling New ticket preserves an unsaved draft; confirming resets it',()=>{
 click('+ New ticket');
 expect(window.confirm).not.toHaveBeenCalled();
 const input=host.querySelector('.it-editor input:not([type=checkbox])');
 act(()=>{input.value='Unsaved entry';Simulate.change(input);});
 window.confirm.mockReturnValueOnce(false);
 click('+ New ticket');
 expect(window.confirm).toHaveBeenCalledTimes(1);
 expect(input.value).toBe('Unsaved entry');
 click('+ New ticket');
 expect(window.confirm).toHaveBeenCalledTimes(2);
 expect(host.querySelector('.it-editor input:not([type=checkbox])').value).toBe('');
});

const disclosure=label=>Array.from(host.querySelectorAll('.it-disclosure-toggle')).find(b=>b.querySelector('strong')?.textContent===label);
const bodyOf=b=>document.getElementById(b.getAttribute('aria-controls'));
test('compact editor preserves entered flight and seat values across collapse and expansion',()=>{
 click('+ New ticket');
 const seat=disclosure('Assigned seats (optional)');
 expect(seat.getAttribute('aria-expanded')).toBe('false');
 expect(bodyOf(seat).hidden).toBe(true);
 click('+ Outbound segment');
 const segment=disclosure('Outbound · Segment 1');
 expect(segment.getAttribute('aria-expanded')).toBe('true');
 const fields=bodyOf(segment);
 const carrier=Array.from(fields.querySelectorAll('label')).find(l=>l.textContent==='Carrier code').querySelector('input');
 act(()=>{carrier.value='DL';Simulate.change(carrier);});
 const renamed=disclosure('Outbound · Segment 1 · DL');
 act(()=>renamed.click());
 expect(bodyOf(renamed).hidden).toBe(true);
 act(()=>renamed.click());
 expect(carrier.value).toBe('DL');
 const itinerary=disclosure('Flight segments');
 act(()=>itinerary.click());
 expect(bodyOf(itinerary).hidden).toBe(true);
 expect(button('GDS Import')).toBeDefined();
 expect(button('Generate preview')).toBeDefined();
 act(()=>itinerary.click());
 expect(bodyOf(itinerary).contains(carrier)).toBe(true);
 const optional=disclosure('Special notes');
 expect(bodyOf(optional).hidden).toBe(true);
 act(()=>optional.click());
 const notes=bodyOf(optional).querySelector('textarea');
 act(()=>{notes.value='Keep this note';Simulate.change(notes);});
 act(()=>optional.click());
 expect(disclosure('Special notes').textContent).toContain('Keep this note');
 act(()=>optional.click());
 expect(notes.value).toBe('Keep this note');
});

test('history pagination supports 105 records, page size selection, direct page jump and correct bounds',()=>{
 const onOffset=jest.fn(),onSize=jest.fn();
 act(()=>root.render(<HistoryPagination total={105} offset={0} size={100} loading={false} onOffset={onOffset} onSize={onSize}/>));
 expect(host.textContent).toContain('1–100 of 105 records');
 click('Next');expect(onOffset).toHaveBeenLastCalledWith(100);
 const jump=host.querySelector('select[aria-label="Go to page"]');
 act(()=>{jump.value='2';Simulate.change(jump);});expect(onOffset).toHaveBeenLastCalledWith(100);
 act(()=>root.render(<HistoryPagination total={105} offset={100} size={100} loading={false} onOffset={onOffset} onSize={onSize}/>));
 expect(host.textContent).toContain('101–105 of 105 records');
 expect(button('Next').disabled).toBe(true);
 click('Previous');expect(onOffset).toHaveBeenLastCalledWith(0);
 const size=host.querySelector('select');act(()=>{size.value='25';Simulate.change(size);});expect(onSize).toHaveBeenCalledWith(25);
 expect(lastOffset(0,100)).toBe(0);expect(lastOffset(100,100)).toBe(0);expect(lastOffset(105,100)).toBe(100);
});

test('ticket history is a separate header-accessible view that preserves the current draft',()=>{
 const previous=process.env.REACT_APP_INDEPENDENT_TICKET_PERSISTENCE_ENABLED;
 process.env.REACT_APP_INDEPENDENT_TICKET_PERSISTENCE_ENABLED='true';
 try {
  act(()=>root.render(<MemoryRouter><IndependentTicketPage/></MemoryRouter>));
  expect(host.querySelector('.it-page-actions').contains(button('Ticket History'))).toBe(true);
  expect(host.querySelector('#it-history-view').hidden).toBe(true);
  click('+ New ticket');
  const input=host.querySelector('.it-editor input:not([type=checkbox])');
  act(()=>{input.value='Keep current draft';Simulate.change(input);});
  click('Ticket History');
  expect(host.querySelector('h1').textContent).toBe('Ticket History');
  expect(host.querySelector('.it-editor-view').hidden).toBe(true);
  expect(host.querySelector('#it-history-view').hidden).toBe(false);
  click('← Back to ticket');
  expect(host.querySelector('h1').textContent).toBe('E-Ticket Generator');
  expect(host.querySelector('.it-editor-view').hidden).toBe(false);
  expect(input.value).toBe('Keep current draft');
  click('Ticket History');
  click('+ New ticket');
  expect(host.querySelector('.it-editor-view').hidden).toBe(false);
  expect(host.querySelector('.it-editor input:not([type=checkbox])').value).toBe('');
 } finally {
  if(previous===undefined)delete process.env.REACT_APP_INDEPENDENT_TICKET_PERSISTENCE_ENABLED;
  else process.env.REACT_APP_INDEPENDENT_TICKET_PERSISTENCE_ENABLED=previous;
 }
});

test('dense history rows show one passenger count, compact route and expandable reference',()=>{
 const {TicketCard,displayPassengerName,historyAirlines}=jest.requireActual('./TicketHistory');
 const ticket={id:'sample',reference:'TEST-REF-1',passengers:['ASHLEY KOCH','JANE DOE'],summary:{email:'example@example.test'},airlines:['DL','WN'],journey:{route:'ORF ↔ CID',label:'Round trip',type:'round',outboundStops:1,inboundStops:1,legs:[{from:'ORF',to:'ATL',carrier:'DL'},{from:'ATL',to:'CID',carrier:'DL'},{from:'CID',to:'ORF',carrier:'WN'}]},sent_count:2,opened_count:1,delivery_count:2,tracked_count:2,issue_count:0,deliveries:[],created_at:'2026-12-07T10:00:00Z'};
 expect(displayPassengerName("ANNE-MARIE O'NEIL")).toBe("Anne-Marie O'Neil");
 expect(displayPassengerName('Mary McDonald')).toBe('Mary McDonald');
 expect(displayPassengerName('JOSÉ ÁLVAREZ')).toBe('José Álvarez');
 expect(historyAirlines(ticket)).toEqual(['DL','WN']);
 act(()=>root.render(<TicketCard ticket={ticket} index={26} busy={false} onOpen={jest.fn()} onDownload={jest.fn()}/>));
 const summary=host.querySelector('details > summary');
 expect(summary.textContent).toContain('26');
 expect(summary.textContent).toContain('Ashley Koch');
 expect(summary.textContent).toContain('2 passengers');
 expect(summary.textContent).not.toContain('+1 more');
 expect(summary.textContent).toContain('ORF ↔ CID');
 expect(summary.textContent).not.toContain('ATL');
 expect(summary.textContent).not.toContain('TEST-REF-1');
 expect(summary.textContent).toContain('Open detected');
 expect(host.querySelector('.it-history-expanded').textContent).toContain('TEST-REF-1');
 expect(host.querySelector('.it-history-expanded').textContent).toContain('ASHLEY KOCH');
 expect(ticket.passengers[0]).toBe('ASHLEY KOCH');
});

test('recent tickets appear only on the idle landing page and open full history',()=>{
 const previous=process.env.REACT_APP_INDEPENDENT_TICKET_PERSISTENCE_ENABLED;
 process.env.REACT_APP_INDEPENDENT_TICKET_PERSISTENCE_ENABLED='true';
 try {
  act(()=>root.render(<MemoryRouter><IndependentTicketPage/></MemoryRouter>));
  expect(host.querySelector('[data-testid="recent-tickets"]')).not.toBeNull();
  click('View all tickets');
  expect(host.querySelector('h1').textContent).toBe('Ticket History');
  expect(host.querySelector('[data-testid="recent-tickets"]')).toBeNull();
  click('← Back to ticket');
  expect(host.querySelector('[data-testid="recent-tickets"]')).not.toBeNull();
  click('+ New ticket');
  expect(host.querySelector('[data-testid="recent-tickets"]')).toBeNull();
  expect(host.querySelector('.it-editor')).not.toBeNull();
 } finally {
  if(previous===undefined)delete process.env.REACT_APP_INDEPENDENT_TICKET_PERSISTENCE_ENABLED;
  else process.env.REACT_APP_INDEPENDENT_TICKET_PERSISTENCE_ENABLED=previous;
 }
});
test('recent tickets fetch the first history page and display at most five rows',async()=>{
 const {RecentTickets}=jest.requireActual('./TicketHistory');
 const api=jest.requireMock('../../shared/api/api').default;
 const records=Array.from({length:7},(_,i)=>({id:'sample-'+i,reference:'REF-'+i,passengers:['Sample '+i],journey:{route:'JFK → SAN',type:'oneway',label:'One way',outboundStops:0},delivery_count:0}));
 api.get.mockResolvedValueOnce({data:{data:records,total:7}});
 const viewAll=jest.fn();
 await act(async()=>{root.render(<RecentTickets refresh={0} busy={false} onViewAll={viewAll} onOpen={jest.fn()} onDownload={jest.fn()}/>);});
 expect(api.get).toHaveBeenCalledWith('/admin/independent-tickets/v1/tickets',{params:{offset:0,limit:10,status:'all',trip:'all'}});
 expect(host.querySelectorAll('.ith-ticket')).toHaveLength(5);
 expect(host.querySelector('.ith-list').textContent).toContain('Sample 4');
 expect(host.querySelector('.ith-list').textContent).not.toContain('Sample 5');
 const viewButton=host.querySelector('.ith-view-all');
 act(()=>viewButton.click());
 expect(viewAll).toHaveBeenCalledTimes(1);
});

 test('booking deep link imports for review without creating or sending a ticket',async()=>{
 const api=jest.requireMock('../../shared/api/api').default;
 const fixture={customer:{name:'Example Traveler',email:'example@example.test',phone:''},passengers:[{name:'Example Traveler',ticketNumber:''}],references:[],segments:[],payment:{show:false,merchants:[]},notes:'',verified:false,documentType:'itinerary'};
 api.get.mockClear();api.post.mockClear();
 api.get.mockResolvedValueOnce({data:{data:fixture,sourceBookingId:'booking-example',reference:'FT-EXAMPLE'}});
 await act(async()=>{root.render(<MemoryRouter key="linked" initialEntries={['/?booking=booking-example']}><IndependentTicketPage/></MemoryRouter>);});
 expect(api.get).toHaveBeenCalledWith('/admin/independent-tickets/v1/bookings/booking-example');
 expect(host.textContent).toContain('Booking imported for review');
 expect(api.post).not.toHaveBeenCalled();
});

test('GDS arrival dates require explicit supplier evidence and conflicting dates are rejected',()=>{
 const base='01 UA 556 Y 31DEC EWRLHR 2200 ';
 expect(parseJourney(base+'1000 NN1',2026,'outbound')[0].arrivalDate).toBe('');
 expect(parseJourney(base+'1000 NN1 ARR=2027-01-01',2026,'outbound')[0].arrivalDate).toBe('2027-01-01');
 expect(parseJourney(base+'1000+1 NN1',2026,'outbound')[0].arrivalDate).toBe('2027-01-01');
 expect(parseJourney(base+'1000+1 NN1 ARR=2027-01-01',2026,'outbound')[0].arrivalDate).toBe('2027-01-01');
 expect(()=>parseJourney(base+'1000+1 NN1 ARR=2026-12-31',2026,'outbound')).toThrow(/conflicting explicit arrival dates/);
 expect(()=>parseJourney(base+'1000 NN1 ARR=2027-02-30',2026,'outbound')).toThrow(/invalid ARR arrival date/);
 expect(parseJourney('01 UA 556 Y 01JAN NRTSFO 1900 1100 NN1 ARR=2026-12-31',2027,'outbound')[0].arrivalDate).toBe('2026-12-31');
});
