import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AMOUNT_VISIBILITY_KEY,readAmountsHidden,saveAmountsHidden,AmountVisibilityToggle,PrivateAmount} from './AmountVisibility';

beforeEach(()=>window.localStorage.clear());
test('default visible, preference stored across navigation and refresh',()=>{
 expect(readAmountsHidden()).toBe(false);
 saveAmountsHidden(true);
 expect(window.localStorage.getItem(AMOUNT_VISIBILITY_KEY)).toBe('true');
 expect(readAmountsHidden()).toBe(true);
 saveAmountsHidden(false);
 expect(readAmountsHidden()).toBe(false);
});
test('hidden amounts replace actual values rather than leaving them in the DOM',()=>{
 const masked=renderToStaticMarkup(<PrivateAmount hidden={true}>$25,715.15</PrivateAmount>);
 expect(masked).toContain('***');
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
