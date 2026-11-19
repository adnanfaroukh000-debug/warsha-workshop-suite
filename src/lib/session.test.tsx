import { act, render, screen, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from './session';
import { bootstrapSession } from './warsha-api';
import type { BootstrapResult } from './warsha-types';
import { heartbeat } from './team-activity';
const auth=vi.hoisted(()=>({ callback: undefined as undefined | ((event:string,session:unknown)=>void) }));
vi.mock('@/integrations/external/client',()=>({externalSupabase:{auth:{getSession:vi.fn(async()=>({data:{session:{user:{id:'u'}}}})),onAuthStateChange:vi.fn((cb)=>{auth.callback=cb;return {data:{subscription:{unsubscribe:vi.fn()}}};}),signOut:vi.fn(async()=>({error:null}))}}}));
vi.mock('./warsha-api',()=>({bootstrapSession:vi.fn()}));
vi.mock('./team-activity',()=>({heartbeat:vi.fn()}));
function Probe(){const s=useSession();return <div>{s.status}:{s.memberships.length}</div>;}
afterEach(()=>{ cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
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
const boot: BootstrapResult = {email_verified:true,email:'synthetic@fixture.invalid',memberships:[{company_id:'c',company_name:'C',is_demo:false,role:'owner',preview_role:null,effective_role:'owner',membership_revision:'v1'}]};
function Draft(){const s=useSession();return <div>{s.status}:{s.effectiveRole}<input aria-label="draft" defaultValue="" /></div>;}
function setupHeartbeat(){
 vi.mocked(heartbeat).mockClear();
 vi.mocked(bootstrapSession).mockResolvedValue(boot);
 vi.mocked(heartbeat).mockResolvedValue({company_id:'c',user_id:'u',role:'owner',effective_role:'owner',membership_revision:'v1',server_time:'2026-11-15T18:00:00Z'});
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 return new QueryClient();
}
it('unchanged successful foreground heartbeat retains drafts and cache without bootstrap refresh',async()=>{
 const q=setupHeartbeat(); const before=vi.mocked(bootstrapSession).mock.calls.length;
 render(<QueryClientProvider client={q}><SessionProvider><Draft/></SessionProvider></QueryClientProvider>);
 await screen.findByText('ready:owner'); await waitFor(()=>expect(heartbeat).toHaveBeenCalled());
 const input=screen.getByLabelText('draft') as HTMLInputElement; input.value='keep me'; q.setQueryData(['private'],42);
 const later=Date.now()+45_001; vi.spyOn(Date,'now').mockReturnValue(later);
 await act(async()=>{window.dispatchEvent(new Event('focus'));});
 expect(heartbeat).toHaveBeenCalledTimes(2);
 expect(input.value).toBe('keep me'); expect(q.getQueryData(['private'])).toBe(42);
 expect(vi.mocked(bootstrapSession).mock.calls.length-before).toBe(1);
});
it('real role transition refreshes membership and clears old finance/drafts',async()=>{
 const q=setupHeartbeat();
 render(<QueryClientProvider client={q}><SessionProvider><Draft/></SessionProvider></QueryClientProvider>);
 await screen.findByText('ready:owner'); await waitFor(()=>expect(heartbeat).toHaveBeenCalled());
 (screen.getByLabelText('draft') as HTMLInputElement).value='private draft'; q.setQueryData(['finance'],42);
 vi.mocked(heartbeat).mockResolvedValue({company_id:'c',user_id:'u',role:'factory',effective_role:'factory',membership_revision:'v2',server_time:''});
 vi.mocked(bootstrapSession).mockResolvedValue({...boot,memberships:[{company_id:'c',company_name:'C',is_demo:false,preview_role:null,role:'factory',effective_role:'factory',membership_revision:'v2'}]});
 const later=Date.now()+45_001; vi.spyOn(Date,'now').mockReturnValue(later);
 await act(async()=>{window.dispatchEvent(new Event('focus'));});
 expect(screen.getByText('ready:factory')).toBeInTheDocument(); expect(q.getQueryData(['finance'])).toBeUndefined(); expect(screen.getByLabelText('draft')).toHaveValue('');
});
it('hidden tab does not heartbeat and foreground failure closes private state',async()=>{
 const q=setupHeartbeat(); vi.mocked(heartbeat).mockClear();
 const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
 render(<QueryClientProvider client={q}><SessionProvider><Draft/></SessionProvider></QueryClientProvider>);
 await screen.findByText('ready:owner'); expect(heartbeat).not.toHaveBeenCalled();
 q.setQueryData(['finance'],42); vi.mocked(heartbeat).mockRejectedValue(Object.assign(new Error('Forbidden'),{code:'FORBIDDEN'})); visibility.mockReturnValue('visible');
 await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));});
 expect(screen.getByText('error:')).toBeInTheDocument(); expect(q.getQueryData(['finance'])).toBeUndefined();
});
it('late heartbeat after sign-out cannot restore identity',async()=>{
 const q=setupHeartbeat(); let resolve: ((value:Awaited<ReturnType<typeof heartbeat>>)=>void)|undefined;
 vi.mocked(heartbeat).mockImplementation(()=>new Promise(r=>{resolve=r;}));
 render(<QueryClientProvider client={q}><SessionProvider><Draft/></SessionProvider></QueryClientProvider>);
 await screen.findByText('ready:owner'); act(()=>auth.callback?.('SIGNED_OUT',null)); await screen.findByText('signed_out:');
 await act(async()=>{resolve?.({company_id:'c',user_id:'u',role:'owner',effective_role:'owner',membership_revision:'v2',server_time:''});});
 expect(screen.getByText('signed_out:')).toBeInTheDocument();
});
function VerificationDraft(){const s=useSession();return <><Draft/><span>{s.verificationStatus}</span></>;}
it('transient failure preserves drafts/cache and retries visibly without bootstrap on unchanged recovery',async()=>{
 const q=setupHeartbeat(); vi.mocked(heartbeat).mockRejectedValueOnce(new Error('network unavailable'));
 const before=vi.mocked(bootstrapSession).mock.calls.length;
 render(<QueryClientProvider client={q}><SessionProvider><VerificationDraft/></SessionProvider></QueryClientProvider>);
 await screen.findByText('retrying');
 const input=screen.getByLabelText('draft') as HTMLInputElement; input.value='unsaved'; q.setQueryData(['finance'],42);
 await act(async()=>{window.dispatchEvent(new Event('focus'));}); expect(heartbeat).toHaveBeenCalledTimes(1);
 vi.spyOn(Date,'now').mockReturnValue(Date.now()+45_001);
 await act(async()=>{window.dispatchEvent(new Event('focus'));});
 expect(screen.getByText('verified')).toBeInTheDocument(); expect(input.value).toBe('unsaved');
 expect(q.getQueryData(['finance'])).toBe(42); expect(vi.mocked(bootstrapSession).mock.calls.length-before).toBe(1);
});
it.each(['NOT_AUTHENTICATED','IDENTITY_MISMATCH'])('structured %s clears private state',async(code)=>{
 const q=setupHeartbeat(); vi.mocked(heartbeat).mockRejectedValue(Object.assign(new Error('denied'),{code}));
 render(<QueryClientProvider client={q}><SessionProvider><Draft/></SessionProvider></QueryClientProvider>);
 await screen.findByText('error:'); expect(screen.getByLabelText('draft')).toHaveValue('');
});
it('a structured FORBIDDEN finance read re-verifies the session immediately and clears cached finance data',async()=>{
 const q=setupHeartbeat(); render(<QueryClientProvider client={q}><SessionProvider><Draft/></SessionProvider></QueryClientProvider>);
 await screen.findByText('ready:owner'); const before=vi.mocked(bootstrapSession).mock.calls.length; q.setQueryData(['finance','x'],7);
 await act(async()=>{ await q.fetchQuery({queryKey:['denied'],queryFn:async()=>{throw Object.assign(new Error('x'),{code:'FORBIDDEN'});},retry:false}).catch(()=>{}); });
 await waitFor(()=>expect(vi.mocked(bootstrapSession).mock.calls.length).toBeGreaterThan(before));
 expect(q.getQueryData(['finance','x'])).toBeUndefined();
});
it('a transient read failure does not re-verify the session',async()=>{
 const q=setupHeartbeat(); render(<QueryClientProvider client={q}><SessionProvider><Draft/></SessionProvider></QueryClientProvider>);
 await screen.findByText('ready:owner'); const before=vi.mocked(bootstrapSession).mock.calls.length;
 await act(async()=>{ await q.fetchQuery({queryKey:['net'],queryFn:async()=>{throw new Error('offline');},retry:false}).catch(()=>{}); });
 expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before);
});
it('repeated denials re-verify at most once per 30 seconds (no refresh loop)',async()=>{
 const q=setupHeartbeat(); render(<QueryClientProvider client={q}><SessionProvider><Draft/></SessionProvider></QueryClientProvider>);
 await screen.findByText('ready:owner'); const before=vi.mocked(bootstrapSession).mock.calls.length;
 const deny=()=>q.fetchQuery({queryKey:['d',Math.random()],queryFn:async()=>{throw Object.assign(new Error('x'),{code:'FORBIDDEN'});},retry:false}).catch(()=>{});
 await act(async()=>{await deny();}); await screen.findByText('ready:owner');
 await act(async()=>{await deny();}); await screen.findByText('ready:owner');
 expect(vi.mocked(bootstrapSession).mock.calls.length-before).toBe(1);
});
