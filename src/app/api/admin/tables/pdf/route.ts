import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getEnv } from "@/server/config/env";
import { getDb } from "@/server/db";
import { business, settings, tables } from "@/server/db/schema";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const db = getDb();

    const [biz] = await db
      .select()
      .from(business)
      .where(eq(business.id, session.businessId))
      .limit(1);
    const [cfg] = await db
      .select()
      .from(settings)
      .where(eq(settings.businessId, session.businessId))
      .limit(1);
    const activeTables = await db
      .select()
      .from(tables)
      .where(
        and(eq(tables.businessId, session.businessId), eq(tables.isActive, true))
      )
      .orderBy(asc(tables.createdAt));

    const baseUrl = getEnv().appUrl.replace(/\/$/, "");
    const pdf = await PDFDocument.create();
    const serif = await pdf.embedFont(StandardFonts.TimesRomanBold);
    const sans = await pdf.embedFont(StandardFonts.Helvetica);
    const sansBold = await pdf.embedFont(StandardFonts.HelveticaBold);

    const brown = rgb(56 / 255, 37 / 255, 29 / 255);
    const caramel = rgb(197 / 255, 139 / 255, 85 / 255);
    const cream = rgb(255 / 255, 250 / 255, 242 / 255);

    const cards =
      activeTables.length > 0
        ? activeTables
        : [{ id: "counter", label: "Counter Sign", token: "" }];

    for (const tbl of cards) {
      // A5 page size (420 x 595 pt) suitable for counter standees & table tents
      const page = pdf.addPage([420, 595]);
      page.drawRectangle({ x: 0, y: 0, width: 420, height: 595, color: cream });
      page.drawRectangle({ x: 0, y: 425, width: 420, height: 170, color: brown });

      const title = biz?.name ?? "Digital Loyalty Cafe";
      page.drawText(title, {
        x: 36,
        y: 535,
        size: 28,
        font: serif,
        color: rgb(1, 1, 1),
      });
      page.drawText("DIGITAL LOYALTY CARD", {
        x: 36,
        y: 510,
        size: 10,
        font: sansBold,
        color: caramel,
      });

      const stampsReq = cfg?.stampsRequired ?? 12;
      const pickCount = cfg?.rewardPickCount ?? 3;
      page.drawText(`Collect ${stampsReq} stamps -> Pick ${pickCount} rewards`, {
        x: 36,
        y: 465,
        size: 15,
        font: sansBold,
        color: rgb(232 / 255, 201 / 255, 157 / 255),
      });

      const targetUrl = tbl.token ? `${baseUrl}/t/${tbl.token}` : baseUrl;
      const qrPng = await QRCode.toBuffer(targetUrl, {
        type: "png",
        width: 480,
        margin: 2,
        errorCorrectionLevel: "H",
        color: { dark: "#38251d", light: "#ffffff" },
      });
      const embeddedQr = await pdf.embedPng(qrPng);
      page.drawRectangle({
        x: 100,
        y: 150,
        width: 220,
        height: 220,
        color: rgb(1, 1, 1),
        borderColor: brown,
        borderWidth: 1.5,
      });
      page.drawImage(embeddedQr, { x: 110, y: 160, width: 200, height: 200 });

      page.drawText(`Scan with phone camera · ${tbl.label}`, {
        x: 36,
        y: 112,
        size: 13,
        font: sansBold,
        color: brown,
      });
      page.drawText("No app download · No OTP · Show barcode at billing", {
        x: 36,
        y: 90,
        size: 10,
        font: sans,
        color: rgb(104 / 255, 74 / 255, 57 / 255),
      });
      page.drawText(targetUrl, {
        x: 36,
        y: 44,
        size: 8,
        font: sans,
        color: rgb(139 / 255, 121 / 255, 109 / 255),
      });
    }

    const pdfBytes = await pdf.save();
    const slug = biz?.slug ?? "loyalty";
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${slug}-table-qrs.pdf"`,
      },
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}
