/** @jest-environment jsdom */
import React from 'react';
import {createRoot} from 'react-dom/client';
import {act,Simulate} from 'react-dom/test-utils';
import Distribution,{StatusStack} from './Distribution';
import {boGet,boPost} from './backofficeApi';
import {useBackOfficeAuth} from './BackOfficeAuthContext';
import AirlineReservationEditor from '../admin/components/AirlineReservationEditor';
import api from '../../shared/api/api';
jest.mock('./backofficeApi',()=>({boGet:jest.fn(),boPost:jest.fn()}));
jest.mock('./BackOfficeAuthContext',()=>({useBackOfficeAuth:jest.fn()}));
jest.mock('../../shared/api/api',()=>({__esModule:true,default:{get:jest.fn(),put:jest.fn()},getApiErrorMessage:()=>''}));
jest.mock('../../shared/components/AirlineLogo',()=>()=>null);
let host,root;
beforeEach(()=>{
 global.IS_REACT_ACT_ENVIRONMENT=true;
 host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);
 useBackOfficeAuth.mockReturnValue({hasPermission:()=>true});
 boGet.mockResolvedValue({bookings:[{id:'b',confirmation_code:'TEST',currency:'USD',collected:'1000.00',total_amount:'1000.00',allocated:'0',authorized:'0',refunded:'0',financial_status:'PAID',status:'TICKETED'}],travel:'UPCOMING'});
});
afterEach(()=>{act(()=>root.unmount());host.remove();jest.clearAllMocks();delete global.IS_REACT_ACT_ENVIRONMENT;});
const render=async ui=>{await act(async()=>{root.render(ui);});};
test('payment refund, issued ticket and travel all remain visible',async()=>{
 await render(<StatusStack payment="PARTIALLY_REFUNDED" ticket="TICKETED" travel="COMPLETED"/>);
 expect(host.textContent).toContain('PARTIALLY REFUNDED');expect(host.textContent).toContain('TICKETED');expect(host.textContent).toContain('COMPLETED');
});
test('no financial read without owner context',async()=>{
 useBackOfficeAuth.mockReturnValue(null);
 await render(<Distribution booking="b"/>);
 expect(boGet).not.toHaveBeenCalled();
});
test('booking and ticket shared allocation posts canonical entity once',async()=>{
 if(!window.crypto)Object.defineProperty(window,"crypto",{configurable:true,value:{}});
 const descriptor=Object.getOwnPropertyDescriptor(window.crypto,'randomUUID');
 Object.defineProperty(window.crypto,'randomUUID',{configurable:true,value:()=> 'unique'});
 try{
  await render(<Distribution booking="b"/>);
  expect(boGet).toHaveBeenCalledWith('/distribution?booking=b');
  act(()=>host.querySelector('.ft-report .bo-button').click());
  const form=host.querySelector('form');
  expect(form.querySelectorAll('option[value="FARETRANSIT"]')).toHaveLength(1);
  const inputs=form.querySelectorAll('input');
  act(()=>{for(const [i,value] of [[0,'350.00'],[2,'Bank'],[3,'R01']]){inputs[i].value=value;Simulate.change(inputs[i]);}});
  await act(async()=>{Simulate.submit(form);});
  expect(boPost).toHaveBeenCalledTimes(1);
  expect(boPost).toHaveBeenCalledWith('/distribution',expect.objectContaining({booking_id:'b',entity:'FARETRANSIT',amount:'350.00',state:'draft',method:'Bank',reference:'R01'}));
 }finally{if(descriptor)Object.defineProperty(window.crypto,'randomUUID',descriptor);else delete window.crypto.randomUUID;}
});
test('moving a segment preserves text tickets, removing a card does not submit',async()=>{
 const segment=id=>({id,source:'flight',carrier:'AC',flight:id,from:'YUL',to:'BOS',date:'2026-12-25'});
 const groups=['ABC123','DEF456'].map((pnr,i)=>({pnr,carrier:'AC',segments:[segment(String(i))],tickets:[{passengerId:'p',issuingCarrier:'AC',ticketNumber:'014000000000'+i}]}));
 api.get.mockResolvedValue({data:{data:{groups,passengers:[{id:'p',name:'Test'}],segments:[segment('0'),segment('1')],saved:true}}});
 await render(<AirlineReservationEditor booking={{id:'b'}} autoOpen/>);
 const checks=host.querySelectorAll('.ft-seg input');
 expect(checks).toHaveLength(4);
 act(()=>checks[1].click());expect(checks[1].checked).toBe(true);expect(checks[3].checked).toBe(false);
 act(()=>host.querySelectorAll('.ft-pnr header button')[3].click());
 expect(host.querySelectorAll('.ft-pnr')).toHaveLength(1);
 expect(host.querySelector('.ft-passenger input').value).toBe('0140000000000');
 expect(api.put).not.toHaveBeenCalled();
});
