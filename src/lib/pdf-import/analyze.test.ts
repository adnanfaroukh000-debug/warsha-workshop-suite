import {it,expect,vi} from "vitest";
import { PDFDocument } from "pdf-lib";
import { handlePdfAnalysis, validatePdf } from "./analyze.server";
it("validates synthetic PDF signature/page count and corrupt input",async()=>{const d=await PDFDocument.create();d.addPage();expect(await validatePdf(await d.save())).toBe(1);await expect(validatePdf(new Uint8Array([1,2]))).rejects.toThrow();const too=await PDFDocument.create();for(let i=0;i<21;i++)too.addPage();await expect(validatePdf(await too.save())).rejects.toThrow("20");});
it("CSRF rejected before body read or auth/model spending",async()=>{const r=new Request("http://localhost/api/pdf-analysis",{method:"POST",headers:{origin:"https://evil.example","sec-fetch-site":"cross-site"},body:"secret"});const spy=vi.spyOn(r,"arrayBuffer");expect((await handlePdfAnalysis(r)).status).toBe(403);expect(spy).not.toHaveBeenCalled();});
it("no token cannot parse or spend AI",async()=>{const r=new Request("http://localhost/api/pdf-analysis",{method:"POST",headers:{origin:"http://localhost","sec-fetch-site":"same-origin"},body:"%PDF-"});expect((await handlePdfAnalysis(r)).status).toBe(401);});
