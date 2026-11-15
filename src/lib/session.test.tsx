import { act, render, screen, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from './session';
import { bootstrapSession } from './warsha-api';
import type { BootstrapResult } from './warsha-types';
const auth=vi.hoisted(()=>({ callback: undefined as undefined | ((event:string,session:unknown)=>void) }));
vi.mock('@/integrations/external/client',()=>({externalSupabase:{auth:{getSession:vi.fn(async()=>({data:{session:{user:{id:'u'}}}})),onAuthStateChange:vi.fn((cb)=>{auth.callback=cb;return {data:{subscription:{unsubscribe:vi.fn()}}};}),signOut:vi.fn(async()=>({error:null}))}}}));
vi.mock('./warsha-api',()=>({bootstrapSession:vi.fn()}));
function Probe(){const s=useSession();return <div>{s.status}:{s.memberships.length}</div>;}
afterEach(cleanup);
it('discards stale bootstrap after logout and clears sensitive cache',async()=>{
 let resolve: ((v:BootstrapResult)=>void)|undefined;
 vi.mocked(bootstrapSession).mockImplementation(()=>new Promise(r=>{resolve=r;}));
 const q=new QueryClient();q.setQueryData(['finance','a'],{secret:1});
 render(<QueryClientProvider client={q}><SessionProvider><Probe/></SessionProvider></QueryClientProvider>);
 await waitFor(()=>expect(bootstrapSession).toHaveBeenCalled());
 act(()=>auth.callback?.('SIGNED_OUT',null));
 await screen.findByText('signed_out:0');
 await act(async()=>{resolve?.({email_verified:true,email:null,memberships:[{company_id:'a',company_name:'A',is_demo:false,role:'owner',preview_role:null,effective_role:'owner'}]});});
 expect(screen.getByText('signed_out:0')).toBeInTheDocument();
 expect(q.getQueryData(['finance','a'])).toBeUndefined();
});
it('does not mislabel failed membership lookup as an uninvited account',async()=>{
 vi.mocked(bootstrapSession).mockRejectedValueOnce(new Error('private backend detail'));
 render(<QueryClientProvider client={new QueryClient()}><SessionProvider><Probe/></SessionProvider></QueryClientProvider>);
 expect(await screen.findByText('error:0')).toBeInTheDocument();
 expect(screen.queryByText('no_membership:0')).not.toBeInTheDocument();
});
