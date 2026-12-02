import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inScope,scopeFor,exactReference,safeNote,safeBookingSummary,employeePilotPath} from '../src/modules/backoffice/employee-workspace.policy.mjs';
const agent=(id,team='team1')=>({id,role:'sales_agent',team:{id:team},permissions:['bookings.flights.view'],permissionScopes:{'bookings.flights.view':'OWN'}});
test('assignment ownership is not creation attribution: A loses access after A to B transfer',()=>{
 const a=agent('A'),b=agent('B'),c=agent('C','team2'),row={assigned_agent_id:'A',created_by_staff_id:'A',team_id:'team1'};
 assert.equal(inScope(a,row,'OWN'),true);assert.equal(inScope(b,row,'OWN'),false);assert.equal(inScope(c,row,'OWN'),false);
 row.assigned_agent_id='B';assert.equal(inScope(a,row,'OWN'),false);assert.equal(inScope(b,row,'OWN'),true);assert.equal(row.created_by_staff_id,'A');
 assert.equal(inScope(c,row,'TEAM'),false);assert.equal(scopeFor(a,'payments.view'),null);
});
test('restricted exact lookup DTO never exposes customer contact, cost or financial status',()=>{
 const row={id:'x',reference:'TFS-123',service_type:'FLIGHT',customer_name:'Customer',customer_email:'private@example.com',customer_phone:'123',supplier_cost:100,total_amount:200,payment_status:'PAID',passport:'secret'};
 const data=safeBookingSummary(row,true);
 for(const k of ['customerName','customer_email','customer_phone','supplier_cost','total','paymentStatus','passport'])assert.equal(Object.hasOwn(data,k),false,k);
 assert.equal(exactReference('tfs-123'),'TFS-123');for(const v of ['%','a,b','TFS-123*','../secret','a b'])assert.equal(exactReference(v),null);
 assert.equal(safeNote('CVV: 123'),null);assert.equal(safeNote('4111 1111 1111 1111'),null);assert.equal(safeNote('Customer requested a callback.'),'Customer requested a callback.');
});
test('staff pilot routes fail closed outside the isolated workspace',()=>{
 for(const p of ['/api/admin/bookings','/api/backoffice/payments','/api/backoffice/employee-workspace/../payments','/api/bookings/search','/api/backoffice/employee-workspaceevil','/api/backoffice/team/users'])assert.equal(employeePilotPath(p),false,p);
 for(const p of ['/api/backoffice/me','/api/backoffice/employee-workspace/bookings?page=1','/api/backoffice/employee-workspace/open'])assert.equal(employeePilotPath(p),true,p);
});
test('transaction and privilege migration safeguards are present (not a database integration test)',()=>{
 const sql=readFileSync(new URL('../migrations/142_employee_workspace_foundation.sql',import.meta.url),'utf8');
 assert.match(sql,/FOR UPDATE/);assert.match(sql,/p_expected_version<>v_version/);assert.match(sql,/REVOKE ALL ON FUNCTION.*FROM PUBLIC, anon, authenticated/);assert.match(sql,/SECURITY INVOKER/);assert.match(sql,/ENABLE ROW LEVEL SECURITY/);assert.match(sql,/REASSIGNED/);
});
