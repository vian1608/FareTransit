import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AMOUNT_MASK,readAmountsHidden,saveAmountsHidden,AmountVisibilityToggle,PrivateAmount} from './AmountVisibility';

beforeEach(()=>{window.localStorage.clear();saveAmountsHidden(true);});
test('new document starts hidden even when a legacy saved preference revealed amounts',()=>{
 window.localStorage.setItem('faretransit.crm.amountsHidden.v1','false');
 jest.isolateModules(()=>{
  const fresh=require('./AmountVisibility');
  expect(fresh.readAmountsHidden()).toBe(true);
 });
});
test('visibility shared within current document without persisting reveal',()=>{
 expect(readAmountsHidden()).toBe(true);
 saveAmountsHidden(false);
 expect(readAmountsHidden()).toBe(false);
 expect(window.localStorage.getItem('faretransit.crm.amountsHidden.v1')).toBe(null);
 saveAmountsHidden(true);
 expect(readAmountsHidden()).toBe(true);
});
test('hidden amounts replace actual values rather than leaving them in the DOM',()=>{
 const masked=renderToStaticMarkup(<PrivateAmount hidden={true}>$25,715.15</PrivateAmount>);
 expect(AMOUNT_MASK).toBe('******');
 expect(masked).toContain('>******</span>');
 expect(renderToStaticMarkup(<PrivateAmount hidden={true}>$5.00</PrivateAmount>)).toBe(masked);
 expect(masked).not.toContain('25,715.15');
 expect(renderToStaticMarkup(<PrivateAmount hidden={false}>$25,715.15</PrivateAmount>)).toContain('$25,715.15');
});
test('eye button exposes accessible action and pressed state',()=>{
 const show=renderToStaticMarkup(<AmountVisibilityToggle hidden={true} label="booking amounts" onToggle={()=>{}}/>);
 expect(show).toContain('aria-label="Show booking amounts"');
 expect(show).toContain('aria-pressed="true"');
 const hide=renderToStaticMarkup(<AmountVisibilityToggle hidden={false} label="booking amounts" onToggle={()=>{}}/>);
 expect(hide).toContain('aria-label="Hide booking amounts"');
 expect(hide).toContain('aria-pressed="false"');
});
