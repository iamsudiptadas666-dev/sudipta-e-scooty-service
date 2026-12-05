import React, { useState, useEffect } from "react";
import { 
  Printer, FileText, Plus, Trash, Search, ChevronRight, 
  User, Phone, ShieldCheck, DollarSign, Wrench, Sparkles, Check, Trash2, Download, X, Layers
} from "lucide-react";
import { Language, TranslationDict } from "../translations";
import { Invoice, InvoicePart, Settings, OfflineTransaction } from "../types";
import { jsPDF } from "jspdf";
import { formatInvoiceItemDescription } from "../utils";
import {
  getInvoicesFromSupabase,
  saveInvoiceToSupabase,
  softDeleteInvoiceInSupabase,
  getOfflineTransactionsFromSupabase,
  isSupabaseConfigured,
  getLastSupabaseError
} from "../lib/supabase";

interface AdminBillingProps {
  lang: Language;
  t: TranslationDict;
  settings?: Settings | null;
}

export default function AdminBilling({ lang, t, settings }: AdminBillingProps) {
  const isBng = lang === "bn";
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [offlineTransactions, setOfflineTransactions] = useState<OfflineTransaction[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeSubTab, setActiveSubTab] = useState<"create" | "history" | "offline">("create");
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const [workshopAddress, setWorkshopAddress] = useState("");
  const [businessHours, setBusinessHours] = useState("");
  const [helplineNumber, setHelplineNumber] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [facebookPage, setFacebookPage] = useState("");
  const [shopGstin, setShopGstin] = useState("");
  const initialized = React.useRef(false);

  useEffect(() => {
    const savedMetadata = JSON.parse(localStorage.getItem("sudipta_invoice_metadata") || "{}");
    
    if (initialized.current) return;
    
    if (Object.keys(savedMetadata).length > 0) {
      setWorkshopAddress(savedMetadata.workshopAddress || "");
      setBusinessHours(savedMetadata.businessHours || "");
      setHelplineNumber(savedMetadata.helplineNumber || "");
      setWhatsappNumber(savedMetadata.whatsappNumber || "");
      setFacebookPage(savedMetadata.facebookPage || "");
      setShopGstin(savedMetadata.shopGstin || "");
    } else if (settings) {
      setWorkshopAddress(isBng 
        ? (settings.visitingCardAddressBen || "পাওয়ার হাউস রোড, কালোবাড়ির দিক, বাঘাযতীন খেলার মাঠ সংলগ্ন উত্তর পার্শ্বে, অশোকনগর, উত্তর ২৪ পরগনা।")
        : (settings.visitingCardAddressEng || "Power House Road Workshop, Near Baghajatin Playground (Towards Kalobari), Ashoknagar, North 24 Parganas.")
      );
      setBusinessHours(isBng ? "সকাল ১০:০০ - রাত ০৮:৩০ (বৃহস্পতিবার বন্ধ)" : "10:00 AM - 08:30 PM (Thursdays Closed)");
      setHelplineNumber(settings.phone || "+91 9064517009");
      setWhatsappNumber(settings.whatsappLink ? settings.whatsappLink.replace("https://wa.me/", "+") : "+91 9064517009");
      setFacebookPage(settings.facebookUrl || "Sudipta E-Scooty Service");
      setShopGstin(settings.shopGstin || "");
    } else {
      setWorkshopAddress(isBng ? "পাওয়ার হাউস রোড, কালোবাড়ির দিক, অশোকনগর, উত্তর ২৪ পরগনা।" : "Power House Road Workshop, Ashoknagar, North 24 Parganas.");
      setBusinessHours(isBng ? "সকাল ১০:০০ - রাত ০৮:৩০" : "10:00 AM - 08:30 PM");
      setHelplineNumber("+91 9064517009");
      setWhatsappNumber("+91 9064517009");
      setFacebookPage("Sudipta E-Scooty Service");
      setShopGstin("");
    }
    initialized.current = true;
  }, [settings, isBng]);

  useEffect(() => {
    if (!initialized.current) return;
    const metadata = { workshopAddress, businessHours, helplineNumber, whatsappNumber, facebookPage, shopGstin };
    localStorage.setItem("sudipta_invoice_metadata", JSON.stringify(metadata));
  }, [workshopAddress, businessHours, helplineNumber, whatsappNumber, facebookPage, shopGstin]);

  // Form states
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [vehicleModel, setVehicleModel] = useState("");
  const [customerGstin, setCustomerGstin] = useState("");
  const [serviceCharge, setServiceCharge] = useState<number>(200);
  const [partsList, setPartsList] = useState<InvoicePart[]>([{ partName: "", price: 0, fittingCharge: 0 }]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);

  useEffect(() => {
    fetchInvoices();
  }, []);

  const fetchInvoices = async () => {
    try {
      setLoading(true);
      const [sbInvoices, sbOffline, invRes, offRes] = await Promise.all([
        isSupabaseConfigured ? getInvoicesFromSupabase() : Promise.resolve(null),
        isSupabaseConfigured ? getOfflineTransactionsFromSupabase() : Promise.resolve(null),
        fetch("/api/invoices").catch(() => null),
        fetch("/api/offline-transactions").catch(() => null)
      ]);

      if (isSupabaseConfigured && Array.isArray(sbInvoices)) {
        setInvoices(sbInvoices);
      } else if (invRes && invRes.ok) {
        setInvoices(await invRes.json());
      }

      if (isSupabaseConfigured && Array.isArray(sbOffline)) {
        setOfflineTransactions(sbOffline);
      } else if (offRes && offRes.ok) {
        setOfflineTransactions(await offRes.json());
      }
    } catch (err) {
      console.error("Failed to fetch data", err);
    } finally {
      setLoading(false);
    }
  };

  const [offlineInventory, setOfflineInventory] = useState<any[]>([]);

  useEffect(() => {
    const saved = localStorage.getItem('sudipta_offline_inventory');
    if (saved) {
      try { setOfflineInventory(JSON.parse(saved)); } catch {}
    }
  }, []);

  const handleAddPartRow = () => {
    setPartsList([...partsList, { partName: "", price: 0, fittingCharge: 0 }]);
  };

  const handleRemovePartRow = (index: number) => {
    if (partsList.length > 1) {
      setPartsList(partsList.filter((_, i) => i !== index));
    } else {
      setPartsList([{ partName: "", price: 0, fittingCharge: 0 }]);
    }
  };

  const handlePartChange = (index: number, field: keyof InvoicePart, value: any) => {
    const updated = [...partsList];
    if (field === "price") {
      updated[index].price = Number(value) || 0;
    } else if (field === "fittingCharge") {
      updated[index].fittingCharge = Number(value) || 0;
    } else {
      updated[index].partName = value;
    }
    setPartsList(updated);
  };

  const partsTotal = partsList.reduce((sum, p) => sum + (p.price || 0) + (p.fittingCharge || 0), 0);
  const currentGrandTotal = serviceCharge + partsTotal;

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const validParts = partsList.filter(p => p.partName.trim() !== "" && (p.price > 0 || (p.fittingCharge || 0) > 0));

    const payload = {
      customerName: customerName || (isBng ? "ওয়াক-ইন কাস্টমার" : "Walk-in Customer"),
      customerPhone: customerPhone,
      vehicleModel: vehicleModel,
      customerGstin: customerGstin,
      serviceCharge: serviceCharge,
      parts: validParts,
      grandTotal: currentGrandTotal,
      date: new Date().toISOString().split("T")[0]
    };

    try {
      const response = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).catch(() => null);

      let newInv: Invoice = response && response.ok
        ? await response.json()
        : { ...payload, id: `INV-${Date.now()}` } as Invoice;

      if (isSupabaseConfigured) {
        const sbOk = await saveInvoiceToSupabase(newInv);
        if (!sbOk) {
          showToast(getLastSupabaseError() || (isBng ? "সুপাবেসে ইনভয়েস সেভ করতে ব্যর্থ হয়েছে।" : "Failed to save invoice to Supabase."), "error");
          return;
        }
      }

      setInvoices(prev => [newInv, ...prev.filter(i => i.id !== newInv.id)]);
      showToast(isBng ? "ইনভয়েস সফলভাবে ডেটাবেসে সংরক্ষণ করা হয়েছে!" : "Invoice successfully saved to database!", "success");
      setSelectedInvoice(newInv);

      setCustomerName("");
      setCustomerPhone("");
      setVehicleModel("");
      setCustomerGstin("");
      setServiceCharge(200);
      setPartsList([{ partName: "", price: 0, fittingCharge: 0 }]);
    } catch (err) {
      console.error(err);
      showToast(isBng ? "ইনভয়েস সেভ করতে ত্রুটি হয়েছে।" : "Error saving invoice.", "error");
    }
  };

  const handleDeleteInvoice = (id: string) => {
    setDeleteConfirmId(id);
  };

  const executeDeleteInvoice = async () => {
    const id = deleteConfirmId;
    if (!id) return;
    const targetInv = invoices.find(i => i.id === id);
    setIsDeleting(true);
    try {
      if (isSupabaseConfigured) {
        const sbOk = await softDeleteInvoiceInSupabase(id, targetInv);
        if (!sbOk) {
          showToast(getLastSupabaseError() || "Failed to delete invoice in Supabase.", "error");
          setDeleteConfirmId(null);
          return;
        }
      }

      await fetch(`/api/invoices/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
      setInvoices(prev => prev.filter(i => i.id !== id));
      if (selectedInvoice?.id === id) {
        setSelectedInvoice(null);
      }
      setDeleteConfirmId(null);
      showToast(isBng ? "ইনভয়েসটি রিসাইকেল বিনে পাঠানো হয়েছে!" : "Invoice moved to Recycle Bin!", "success");
    } catch (err) {
      console.error(err);
      showToast(isBng ? "ইনভয়েস মুছতে ব্যর্থ হয়েছে।" : "Failed to delete invoice.", "error");
    } finally {
      setIsDeleting(false);
    }
  };

  const triggerDirectPrint = (invoiceObj: Invoice) => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      handleDownloadPDF(invoiceObj);
      showToast(isBng ? "প্রিন্ট পপআপ ব্লক থাকায় PDF ডাউনলোড করা হয়েছে।" : "Popup blocked — downloaded PDF instead.", "success");
      return;
    }

    const partsRows = invoiceObj.parts.map((p) => `
      <tr>
        <td style="padding: 12px; font-size: 13px; border-bottom: 1px solid #e2e8f0;">${formatInvoiceItemDescription(p.partName)}</td>
        <td style="padding: 12px; font-size: 13px; text-align: right; font-family: monospace; border-bottom: 1px solid #e2e8f0;">₹ ${(p.price || 0).toLocaleString()}</td>
        <td style="padding: 12px; font-size: 13px; text-align: center; border-bottom: 1px solid #e2e8f0;">1 unit</td>
        <td style="padding: 12px; font-size: 13px; text-align: right; font-family: monospace; font-weight: bold; border-bottom: 1px solid #e2e8f0;">₹ ${((p.price || 0) + (p.fittingCharge || 0)).toLocaleString()}</td>
      </tr>
    `).join("");

    printWindow.document.write(`
      <html>
        <head>
          <title>Invoice - ${invoiceObj.id}</title>
          <style>
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 40px; color: #1e293b; line-height: 1.5; }
            .header { display: flex; justify-content: space-between; border-bottom: 3px solid #10b981; padding-bottom: 20px; margin-bottom: 30px; }
            .brand-name { font-size: 26px; font-weight: 800; color: #10b981; margin: 0; }
            .subtitle { font-size: 11px; color: #059669; font-weight: bold; margin: 4px 0 0 0; text-transform: uppercase; letter-spacing: 0.5px; }
            .meta-info { text-align: right; }
            .invoice-title { font-size: 26px; font-weight: 900; color: #0f172a; margin: 0; text-transform: uppercase; letter-spacing: 1px; }
            .invoice-id { font-family: monospace; font-size: 13px; font-weight: bold; color: #475569; margin-top: 4px; }
            .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 30px; }
            .card { background-color: #f8fafc; border: 1px solid #e2e8f0; padding: 18px; border-radius: 12px; }
            table { width: 100%; border-collapse: collapse; text-align: left; margin-top: 10px; }
            th { background-color: #0f172a; color: white; padding: 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
            td { padding: 12px; border-bottom: 1px solid #e2e8f0; }
            .totals { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; margin-top: 35px; }
            .total-box { background-color: #f0fdf4; border: 1.5px solid #10b981; border-radius: 12px; padding: 16px 24px; width: 300px; }
            .grand-total { font-weight: bold; font-size: 18px; color: #065f46; display: flex; justify-content: space-between; align-items: center; }
            @media print { button { display: none; } }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1 class="brand-name">Sudipta E-Scooty Service</h1>
              <p class="subtitle">Professional EV Scooter Sales, Repairs & Battery Specialist</p>
              <div style="font-size: 11px; color: #475569; margin-top: 8px; max-width: 480px; line-height: 1.6;">
                <strong>Workshop Address:</strong> ${workshopAddress}<br/>
                ${shopGstin ? `<strong>GSTIN:</strong> ${shopGstin}<br/>` : ''}
                <strong>Helpline:</strong> ${helplineNumber} | <strong>WhatsApp:</strong> ${whatsappNumber}<br/>
                <strong>Hours:</strong> ${businessHours}
              </div>
            </div>
            <div class="meta-info">
              <h2 class="invoice-title">TAX INVOICE / BILL</h2>
              <div class="invoice-id">Invoice No: ${invoiceObj.id}</div>
              <div style="font-size: 12px; margin-top: 4px; color: #475569; font-weight: 500;">Date: ${invoiceObj.date}</div>
            </div>
          </div>
          <div class="grid-2">
            <div class="card">
              <div style="font-size: 10px; color: #059669; font-weight: 800; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px;">BILLED TO:</div>
              <div style="font-weight: bold; font-size: 15px; color: #0f172a;">${invoiceObj.customerName}</div>
              <div style="font-size: 12px; color: #475569; margin-top: 4px;">Phone: ${invoiceObj.customerPhone || "N/A"}</div>
              ${invoiceObj.customerGstin ? `<div style="font-size: 11px; color: #475569; margin-top: 2px;">GSTIN: ${invoiceObj.customerGstin}</div>` : ''}
            </div>
            <div class="card">
              <div style="font-size: 10px; color: #059669; font-weight: 800; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px;">VEHICLE / ASSET:</div>
              <div style="font-weight: bold; font-size: 15px; color: #0f172a;">${invoiceObj.vehicleModel || "General EV Scooter"}</div>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th style="border-top-left-radius: 8px; border-bottom-left-radius: 8px;">Item Description</th>
                <th style="text-align: right;">Unit Price</th>
                <th style="text-align: center;">Qty</th>
                <th style="text-align: right; border-top-right-radius: 8px; border-bottom-right-radius: 8px;">Total (₹)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="padding: 12px; font-size: 13px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">Professional Labor & Service Charge</td>
                <td style="padding: 12px; font-size: 13px; text-align: right; font-family: monospace; border-bottom: 1px solid #e2e8f0;">₹ ${(invoiceObj.serviceCharge || 0).toLocaleString()}</td>
                <td style="padding: 12px; font-size: 13px; text-align: center; border-bottom: 1px solid #e2e8f0;">1 service</td>
                <td style="padding: 12px; font-size: 13px; text-align: right; font-family: monospace; font-weight: bold; border-bottom: 1px solid #e2e8f0;">₹ ${(invoiceObj.serviceCharge || 0).toLocaleString()}</td>
              </tr>
              ${partsRows}
            </tbody>
          </table>
          <div class="totals">
            <div class="total-box">
              <div style="display: flex; justify-content: space-between; font-size: 12px; color: #475569; margin-bottom: 8px; border-bottom: 1px solid #bbf7d0; padding-bottom: 8px;">
                <span>Subtotal Items:</span>
                <span style="font-family: monospace; font-weight: 600;">₹ ${(invoiceObj.grandTotal || 0).toLocaleString()}</span>
              </div>
              <div class="grand-total">
                <span>Grand Total:</span>
                <span style="font-family: monospace;">₹ ${(invoiceObj.grandTotal || 0).toLocaleString()}</span>
              </div>
            </div>
          </div>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(() => { window.close(); }, 500);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleDownloadPDF = (invoiceObj: Invoice) => {
    const doc = new jsPDF();
    
    // Left Header
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(16, 185, 129);
    doc.text("Sudipta E-Scooty Service", 15, 15);
    
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text("Professional EV Scooter Sales, Repairs & Battery Specialist", 15, 20);
    
    doc.setTextColor(30, 41, 59);
    const workshopText = `Workshop: ${workshopAddress || "Power House Road, Near Baghajatin Playground, Ashoknagar"}`;
    const splitWorkshop = doc.splitTextToSize(workshopText, 110);
    doc.text(splitWorkshop, 15, 24);
    
    let nextY = 24 + (splitWorkshop.length * 4);
    if (shopGstin) {
      doc.text(`GSTIN: ${shopGstin} | Helpline: ${helplineNumber}`, 15, nextY);
    } else {
      doc.text(`Helpline: ${helplineNumber} | WhatsApp: ${whatsappNumber}`, 15, nextY);
    }
    nextY += 5;

    // Right Header (Invoice Details)
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text("TAX INVOICE", 195, 15, { align: "right" });
    
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Invoice No: ${invoiceObj.id}`, 195, 20, { align: "right" });
    doc.text(`Date: ${invoiceObj.date}`, 195, 24, { align: "right" });

    // Divider Line
    const lineY = Math.max(nextY, 34);
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(0.5);
    doc.line(15, lineY, 195, lineY);

    // Billed To Section
    let billedY = lineY + 7;
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(16, 185, 129);
    doc.text("BILLED TO:", 15, billedY);
    
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    doc.text(`Name: ${invoiceObj.customerName}`, 15, billedY + 5);
    doc.text(`Phone: ${invoiceObj.customerPhone || "N/A"}`, 15, billedY + 10);
    doc.text(`Vehicle: ${invoiceObj.vehicleModel || "General EV Scooter"}`, 15, billedY + 15);

    // Items Table
    let y = billedY + 25;
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text("ITEM DESCRIPTION", 15, y);
    doc.text("UNIT", 120, y, { align: "center" });
    doc.text("TOTAL", 195, y, { align: "right" });
    y += 2;
    doc.setDrawColor(203, 213, 225);
    doc.line(15, y, 195, y);
    y += 6;

    doc.setFont("Helvetica", "normal");
    doc.setTextColor(30, 41, 59);
    doc.text("Professional Labor & Service Charge", 15, y);
    doc.text("1 service", 120, y, { align: "center" });
    doc.text(`INR ${(invoiceObj.serviceCharge || 0).toLocaleString()}`, 195, y, { align: "right" });
    y += 8;

    invoiceObj.parts.forEach((p) => {
      const partDesc = formatInvoiceItemDescription(p.partName);
      const splitDesc = doc.splitTextToSize(partDesc, 95);
      doc.text(splitDesc, 15, y);
      doc.text("1 unit", 120, y, { align: "center" });
      const itemTotal = (p.price || 0) + (p.fittingCharge || 0);
      doc.text(`INR ${itemTotal.toLocaleString()}`, 195, y, { align: "right" });
      y += Math.max(8, splitDesc.length * 5);
    });

    doc.setDrawColor(226, 232, 240);
    doc.line(15, y, 195, y);
    y += 6;

    doc.setFillColor(240, 253, 244);
    doc.rect(125, y, 70, 10, "F");

    doc.setFont("Helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(6, 95, 70);
    doc.text("GRAND TOTAL:", 130, y + 7);
    doc.text(`INR ${(invoiceObj.grandTotal || 0).toLocaleString()}`, 190, y + 7, { align: "right" });

    doc.save(`Invoice_${invoiceObj.id}.pdf`);
  };

  const filteredInvoices = invoices.filter(inv => {
    const q = searchQuery.toLowerCase();
    return (
      inv.id.toLowerCase().includes(q) ||
      inv.customerName.toLowerCase().includes(q) ||
      inv.customerPhone.includes(q)
    );
  });

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Toast Notification */}
      {toast && (
        <div className={`fixed top-6 right-6 z-50 px-4 py-3 rounded-2xl shadow-xl text-xs font-bold text-white flex items-center gap-2 border ${toast.type === "success" ? "bg-emerald-600 border-emerald-500" : "bg-rose-600 border-rose-500"}`}>
          {toast.type === "success" ? <Check className="w-4 h-4" /> : <X className="w-4 h-4" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-sm w-full p-6 border border-slate-100 dark:border-slate-800 shadow-2xl space-y-4 animate-scale-up">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {isBng ? "ইনভয়েস মুছে ফেলতে চান?" : "Delete Invoice Record?"}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isBng ? "এই ইনভয়েসটি রিসাইকেল বিনে চলে যাবে এবং পরে রিস্টোর করা যাবে।" : "This invoice will be moved to the Recycle Bin."}
            </p>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="flex-1 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                {isBng ? "বাতিল" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={executeDeleteInvoice}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer"
              >
                {isDeleting ? "..." : (isBng ? "ডিলিট করুন" : "Delete")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            {isBng ? "প্রফেশনাল বিলিং ও ইনভয়েস জেনারেটর" : "Professional Billing & Invoice Generator"}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isBng ? "গ্রাহকের জন্য আধুনিক, ত্রুটিমুক্ত এবং পেশাদার ট্যাক্স ইনভয়েস তৈরি ও প্রিন্ট করুন।" : "Create, print and persist professional tax invoices with zero overlap."}
          </p>
        </div>
        <div className="flex bg-slate-100 dark:bg-slate-950 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setActiveSubTab("create")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${activeSubTab === "create" ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm" : "text-slate-500 hover:text-slate-800 dark:hover:text-white"}`}
          >
            {isBng ? "নতুন বিল তৈরি" : "Create Invoice"}
          </button>
          <button
            onClick={() => setActiveSubTab("history")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${activeSubTab === "history" ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm" : "text-slate-500 hover:text-slate-800 dark:hover:text-white"}`}
          >
            {isBng ? "ইনভয়েস ইতিহাস" : "Invoice History"}
          </button>
          <button
            onClick={() => setActiveSubTab("offline")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${activeSubTab === "offline" ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm" : "text-slate-500 hover:text-slate-800 dark:hover:text-white"}`}
          >
            {isBng ? "অফলাইন লগ" : "Offline Log"}
          </button>
        </div>
      </div>

      {activeSubTab === "create" ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Main Modern Form */}
          <form onSubmit={handleSaveInvoice} className="xl:col-span-7 bg-white dark:bg-slate-900 p-6 md:p-8 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-lg space-y-6">
            
            {/* Customer & Vehicle Info Section */}
            <div className="space-y-4">
              <h4 className="text-xs font-black tracking-wider uppercase text-indigo-600 dark:text-indigo-400 flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <User className="w-4 h-4" />
                {isBng ? "গ্রাহক ও বাহনের বিবরণ" : "Customer & Vehicle Information"}
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400">{isBng ? "গ্রাহকের নাম *" : "Customer Name *"}</label>
                  <input type="text" required value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder={isBng ? "যেমন: সুব্রত দাস" : "e.g. Subrata Das"} className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white focus:ring-2 focus:ring-indigo-500/20 outline-none" />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400">{isBng ? "ফোন নম্বর" : "Phone Number"}</label>
                  <input type="tel" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} placeholder="+91 98300..." className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white focus:ring-2 focus:ring-indigo-500/20 outline-none" />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400">{isBng ? "স্কুটার / ব্যাটারি মডেল" : "Vehicle / Asset Model"}</label>
                  <input type="text" value={vehicleModel} onChange={e => setVehicleModel(e.target.value)} placeholder={isBng ? "যেমন: Sudipta Eco Glide S1" : "e.g. Sudipta Eco Glide S1"} className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white focus:ring-2 focus:ring-indigo-500/20 outline-none" />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400">{isBng ? "গ্রাহক জিএসটি (ঐচ্ছিক)" : "Customer GSTIN (Optional)"}</label>
                  <input type="text" value={customerGstin} onChange={e => setCustomerGstin(e.target.value)} placeholder="19AAAAA0000A1Z5" className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white focus:ring-2 focus:ring-indigo-500/20 outline-none font-mono" />
                </div>
              </div>
            </div>

            {/* Labor & Service Charge Section */}
            <div className="space-y-4">
              <h4 className="text-xs font-black tracking-wider uppercase text-indigo-600 dark:text-indigo-400 flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <Wrench className="w-4 h-4" />
                {isBng ? "লেবার ও সার্ভিস চার্জ (Labor & Service Charge)" : "Labor & Service Charge"}
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    {isBng ? "সার্ভিস / রিপেয়ারিং লেবার মূল্য (₹)" : "Professional Labor Charge Amount (₹)"}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₹</span>
                    <input 
                      type="number" 
                      required 
                      value={serviceCharge} 
                      onChange={e => setServiceCharge(Number(e.target.value))} 
                      className="w-full text-xs p-3 pl-8 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white font-mono font-bold focus:ring-2 focus:ring-indigo-500/20 outline-none" 
                    />
                  </div>
                  <p className="text-[10px] text-slate-400">
                    {isBng ? "নিখুঁত ডায়াগনোসিস, ওয়্যারিং চেক ও রিপেয়ারিং সার্ভিস চার্জ।" : "Includes professional diagnostics, sensor check & wiring labor."}
                  </p>
                </div>
              </div>
            </div>

            {/* Spare Parts & Items Section */}
            <div className="space-y-4">
              <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-black tracking-wider uppercase text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                  <Layers className="w-4 h-4" />
                  {isBng ? "খুচরা যন্ত্রাংশ ও পরিমাণ (Spare Parts & Units)" : "Spare Parts & Units"}
                </h4>
                <button 
                  type="button" 
                  onClick={handleAddPartRow} 
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 text-xs font-bold rounded-xl hover:bg-indigo-100 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> 
                  {isBng ? "নতুন আইটেম যোগ করুন" : "Add Part Row"}
                </button>
              </div>

              <div className="space-y-3">
                {partsList.map((part, index) => (
                  <div key={index} className="bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase text-slate-400">
                        {isBng ? `আইটেম #${index + 1}` : `Item Row #${index + 1}`}
                      </span>
                      {partsList.length > 1 && (
                        <button 
                          type="button" 
                          onClick={() => handleRemovePartRow(index)} 
                          className="text-rose-500 hover:text-rose-700 p-1 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-6 space-y-1">
                        <label className="text-[10px] font-bold text-slate-400 uppercase">{isBng ? "পার্টস বা ব্যাটারির নাম" : "Part / Item Description"}</label>
                        <input
                          list="spare-parts-catalog"
                          className="w-full text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-900 dark:text-white outline-none"
                          value={part.partName}
                          placeholder={isBng ? "যেমন: LFP Battery 60V বা Brake Pad" : "Type part name or select..."}
                          onChange={e => {
                            const value = e.target.value;
                            const selectedPart = offlineInventory.find(p => p.name === value);
                            const updated = [...partsList];
                            updated[index].partName = value;
                            updated[index].price = selectedPart ? selectedPart.retail : (updated[index].price || 0);
                            updated[index].fittingCharge = selectedPart ? selectedPart.fittingCharge : (updated[index].fittingCharge || 0);
                            setPartsList(updated);
                          }}
                        />
                        <datalist id="spare-parts-catalog">
                          {offlineInventory.map(p => <option key={p.id} value={p.name} />)}
                        </datalist>
                      </div>

                      <div className="sm:col-span-3 space-y-1">
                        <label className="text-[10px] font-bold text-slate-400 uppercase">{isBng ? "মূল্য (₹)" : "Price (₹)"}</label>
                        <input 
                          type="number" 
                          placeholder="0" 
                          value={part.price || ""} 
                          onChange={e => handlePartChange(index, "price", e.target.value)} 
                          className="w-full text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-900 dark:text-white font-mono font-semibold outline-none" 
                        />
                      </div>

                      <div className="sm:col-span-3 space-y-1">
                        <label className="text-[10px] font-bold text-slate-400 uppercase">{isBng ? "ফিটিং চার্জ (₹)" : "Fitting (₹)"}</label>
                        <input 
                          type="number" 
                          placeholder="0" 
                          value={part.fittingCharge || ""} 
                          onChange={e => handlePartChange(index, "fittingCharge" as any, e.target.value)} 
                          className="w-full text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-900 dark:text-white font-mono font-semibold outline-none" 
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Dynamic Workshop Metadata Customization */}
            <div className="bg-emerald-50/55 dark:bg-emerald-950/25 p-5 rounded-3xl border border-emerald-100 dark:border-emerald-900/40 space-y-4">
              <h4 className="text-xs font-black text-emerald-900 dark:text-emerald-300 uppercase tracking-wider flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                {isBng ? "ইনভয়েস হেডার ও ফুটার সেটিংস (Workshop Details)" : "Invoice Header & Footer Details"}
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1 md:col-span-2">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">{isBng ? "ওয়ার্কশপ ঠিকানা" : "Workshop Address"}</label>
                  <input type="text" value={workshopAddress} onChange={e => setWorkshopAddress(e.target.value)} className="w-full text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">{isBng ? "হেল্পলাইন ফোন" : "Helpline Phone"}</label>
                  <input type="text" value={helplineNumber} onChange={e => setHelplineNumber(e.target.value)} className="w-full text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">{isBng ? "জিএসটি নম্বর (GSTIN)" : "GSTIN Number"}</label>
                  <input type="text" value={shopGstin} onChange={e => setShopGstin(e.target.value)} placeholder="Optional GSTIN" className="w-full text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white font-mono" />
                </div>
              </div>
            </div>

            {/* Save & Submit Button */}
            <div className="pt-2 flex justify-end">
              <button 
                type="submit" 
                className="w-full md:w-auto bg-gradient-to-r from-indigo-600 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 text-white px-8 py-3.5 rounded-2xl text-xs font-bold shadow-xl shadow-indigo-500/20 transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <FileText className="w-4 h-4" />
                <span>{isBng ? "ইনভয়েস সেভ ও প্রিন্ট করুন" : "Save & Generate Professional Invoice"}</span>
              </button>
            </div>
          </form>

          {/* Live Professional Invoice Preview Card */}
          <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-2xl sticky top-24">
             <div className="bg-slate-950 text-white p-4 flex justify-between items-center border-b border-slate-800">
               <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400 flex items-center gap-1.5">
                 <Printer className="w-3.5 h-3.5" />
                 {isBng ? "লাইভ ইনভয়েস প্রিভিউ" : "Live Tax Invoice Preview"}
               </span>
               <span className="text-xs font-mono font-bold text-emerald-400">₹ {(currentGrandTotal || 0).toLocaleString()}</span>
             </div>

             <div className="p-6 md:p-8 space-y-6 text-slate-800 dark:text-slate-100">
                <div className="text-center space-y-1 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <h4 className="font-extrabold text-base tracking-tight text-slate-950 dark:text-white">Sudipta E-Scooty Service</h4>
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold uppercase">{isBng ? "ইলেকট্রিক স্কুটি সেলস, সার্ভিস ও ব্যাটারি এক্সপার্ট" : "EV Scooter Sales, Repairs & Battery Specialist"}</p>
                  <p className="text-[10px] text-slate-500 pt-1 leading-relaxed">{workshopAddress}</p>
                </div>

                <div className="grid grid-cols-2 gap-4 text-xs bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-200/60 dark:border-slate-800">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 block uppercase">{isBng ? "গ্রাহক" : "Billed To"}</span>
                    <strong className="text-slate-900 dark:text-white text-xs">{customerName || (isBng ? "ওয়াক-ইন কাস্টমার" : "Walk-in Customer")}</strong>
                    <span className="block text-[10px] text-slate-500">{customerPhone || "+91 --"}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-bold text-slate-400 block uppercase">{isBng ? "বাহন মডেল" : "Vehicle Model"}</span>
                    <strong className="text-slate-900 dark:text-white text-xs">{vehicleModel || "EV Scooter"}</strong>
                    <span className="block text-[10px] text-slate-500 font-mono">Date: {new Date().toLocaleDateString()}</span>
                  </div>
                </div>

                {/* Items Summary Table */}
                <div className="space-y-2">
                  <div className="text-[10px] font-black uppercase text-slate-400 tracking-wider">
                    {isBng ? "আইটেম বিবরণ ও চার্জ" : "Items & Labor Breakdown"}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    <div className="py-2 flex justify-between items-center">
                      <span className="text-slate-600 dark:text-slate-300">Professional Labor / Service Charge</span>
                      <span className="font-mono font-bold">₹ {serviceCharge}</span>
                    </div>
                    {partsList.filter(p => p.partName.trim() !== "").map((p, idx) => (
                      <div key={idx} className="py-2 flex justify-between items-center">
                        <span className="text-slate-600 dark:text-slate-300">{p.partName}</span>
                        <span className="font-mono font-bold">₹ {(p.price || 0) + (p.fittingCharge || 0)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Grand Total Box */}
                <div className="bg-emerald-50/80 dark:bg-emerald-950/40 p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800 flex justify-between items-center">
                  <span className="text-xs font-black text-emerald-900 dark:text-emerald-300 uppercase tracking-wide">
                    {isBng ? "সর্বমোট প্রদেয় (Grand Total):" : "Grand Total:"}
                  </span>
                  <span className="text-lg font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                    ₹ {(currentGrandTotal || 0).toLocaleString()}
                  </span>
                </div>

                {/* Actions */}
                {invoices.length > 0 && selectedInvoice && (
                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => triggerDirectPrint(selectedInvoice)}
                      className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{isBng ? "প্রিন্ট করুন" : "Print Invoice"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadPDF(selectedInvoice)}
                      className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isBng ? "PDF ডাউনলোড" : "Download PDF"}</span>
                    </button>
                  </div>
                )}
             </div>
          </div>
        </div>
      ) : activeSubTab === "offline" ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-lg p-8 space-y-6">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            {isBng ? "অফলাইন ট্রানজ্যাকশন লগ" : "Offline Transaction Ledger"}
          </h4>
          <div className="p-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-400 text-xs">
            {isBng ? "কোনো অফলাইন ট্রানজ্যাকশন এন্ট্রি নেই।" : "No offline transactions logged yet."}
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-lg p-6 md:p-8 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {isBng ? "সংরক্ষিত ইনভয়েস ইতিহাস" : "Saved Invoices History"}
            </h4>
            <div className="relative w-full md:w-72">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input 
                type="text" 
                value={searchQuery} 
                onChange={e => setSearchQuery(e.target.value)} 
                placeholder={isBng ? "ইনভয়েস আইডি বা নাম দিয়ে খুঁজুন..." : "Search invoice ID or customer..."} 
                className="w-full text-xs p-2.5 pl-10 rounded-xl border border-slate-200 dark:border-slate-800 dark:bg-slate-950 dark:text-white outline-none" 
              />
            </div>
          </div>

          {filteredInvoices.length === 0 ? (
            <div className="p-16 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-400 text-xs">
              {isBng ? "কোনো ইনভয়েস পাওয়া যায়নি।" : "No invoices found in database."}
            </div>
          ) : (
            <div className="border border-slate-100 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white font-semibold uppercase tracking-wider">
                      <th className="p-4">{isBng ? "ইনভয়েস আইডি" : "Invoice No"}</th>
                      <th className="p-4">{isBng ? "গ্রাহকের নাম ও ফোন" : "Customer & Phone"}</th>
                      <th className="p-4">{isBng ? "বাহন মডেল" : "Vehicle Model"}</th>
                      <th className="p-4 text-right">{isBng ? "গ্র্যান্ড টোটাল" : "Grand Total"}</th>
                      <th className="p-4 text-center">{isBng ? "তারিখ" : "Date"}</th>
                      <th className="p-4 text-center">{isBng ? "অ্যাকশন" : "Actions"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-950 transition text-slate-700 dark:text-slate-300">
                        <td className="p-4 font-mono font-bold text-indigo-600 dark:text-indigo-400">{inv.id}</td>
                        <td className="p-4">
                          <strong className="text-slate-900 dark:text-white block">{inv.customerName}</strong>
                          <span className="text-[10px] text-slate-400 font-mono">{inv.customerPhone || "N/A"}</span>
                        </td>
                        <td className="p-4 font-medium">{inv.vehicleModel || "EV Scooter"}</td>
                        <td className="p-4 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">₹ {(inv.grandTotal || 0).toLocaleString()}</td>
                        <td className="p-4 text-center text-slate-400 font-mono">{inv.date}</td>
                        <td className="p-4 text-center">
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => triggerDirectPrint(inv)}
                              className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] rounded-xl hover:bg-indigo-100 transition cursor-pointer flex items-center gap-1"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>{isBng ? "প্রিন্ট" : "Print"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadPDF(inv)}
                              className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] rounded-xl hover:bg-emerald-100 transition cursor-pointer flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteInvoice(inv.id)}
                              className="px-3 py-1.5 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold text-[11px] rounded-xl hover:bg-rose-100 transition cursor-pointer flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{isBng ? "ডিলিট" : "Delete"}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
