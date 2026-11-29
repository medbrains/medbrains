import MedBrainsKit
import SwiftUI

/// The staff registry, in the order apps/mobile-staff/src/modules/index.ts
/// keeps it. Order is not cosmetic: the shell opens on the first permitted
/// module, so this list decides where each role lands. A receptionist holds
/// `billing.invoices.list` for taking payments, and with reception at the
/// bottom that landed them in Billing every morning. Desk and clinical
/// modules first, cross-cutting ones after.
enum StaffModules {
    static let registry: [AppModule] = [
        AppModule(
            id: "doctor", displayName: "Doctor", symbol: "stethoscope",
            requiredPermissions: ["opd.visit.update"], appCodes: ["Mobile-Doctor"]
        ) { AnyView(DoctorHomeView()) },
        AppModule(
            id: "nurse", displayName: "Nurse", symbol: "cross.case",
            requiredPermissions: ["nurse.dashboard.view"], appCodes: ["Mobile-Nurse"]
        ) { AnyView(NurseHomeView()) },
        AppModule(
            id: "reception", displayName: "Reception", symbol: "person.badge.clock",
            requiredPermissions: ["front_office.queue.list"],
            appCodes: ["Desktop-Kiosk", "Desktop-Workstation", "Mobile-Admin", "Mobile-Security"]
        ) { AnyView(ReceptionHomeView()) },
        // Beside reception, never before it: the desk lands on its own work, and a front-office role without the registration queue still gets Scan & Share.
        AppModule(
            id: "scan-share", displayName: "Scan & Share", symbol: "qrcode.viewfinder",
            requiredPermissions: [AbdmPermission.scanShareView],
            appCodes: ["Desktop-Kiosk", "Desktop-Workstation", "Mobile-Admin"]
        ) { AnyView(ScanShareHomeView()) },
        module(
            "pharmacy", "Pharmacy", "pills", ["pharmacy.prescriptions.list"],
            apps: ["Mobile-Pharmacist"]),
        AppModule(
            id: "deliveries", displayName: "Deliveries", symbol: "shippingbox",
            requiredPermissions: ["pharmacy.deliveries.view", "pharmacy.deliveries.complete"],
            appCodes: ["Mobile-Pharmacist"]
        ) { AnyView(DeliveriesHomeView()) },
        module(
            "lab", "Lab", "testtube.2", ["lab.orders.list"],
            apps: ["Mobile-LabTech", "Mobile-Phlebo"]),
        module(
            "blood-bank", "Blood Bank", "drop", ["blood_bank.inventory.list"],
            apps: ["Mobile-LabTech", "Mobile-Nurse", "Mobile-Doctor"]),
        module(
            "billing", "Billing", "indianrupeesign.circle", ["billing.invoices.list"],
            apps: ["Mobile-Admin", "Desktop-Workstation"]),
        module(
            "bme", "BME", "wrench.and.screwdriver", ["bme.equipment.list"],
            apps: ["Mobile-BME", "Desktop-DeviceBridge", "Mobile-Vendor"]),
        module(
            "facilities", "Facilities", "building.2", ["facilities.work_orders.list"],
            apps: ["Mobile-BME", "Mobile-Housekeeping", "TV-Wayfinding"]),
        module(
            "housekeeping", "Housekeeping", "bed.double", ["housekeeping.cleaning.list"],
            apps: ["Mobile-Housekeeping", "TV-Ward"]),
        // Any of: a gate-only guard still gets the scanner, an auditor only the incident register.
        AppModule(
            id: "security", displayName: "Security", symbol: "shield.lefthalf.filled",
            requiredPermissions: [],
            requiredAnyPermissions: [
                SecurityPermission.verifyPass, SecurityPermission.listIncidents,
            ], appCodes: ["Mobile-Security", "TV-Emergency"]
        ) { AnyView(SecurityHomeView()) },
        module("hr", "HR", "person.2", ["hr.attendance.list"], apps: ["Mobile-Admin"]),
        // Any role that answers patients' apps: an ambulance driver or blood-bank technician lands here, everyone else on their own desk first.
        AppModule(
            id: "uhi", displayName: "UHI requests", symbol: "antenna.radiowaves.left.and.right",
            requiredPermissions: [UhiRequests.Permission.view],
            appCodes: ["Mobile-Admin", "Desktop-Workstation", "Mobile-LabTech"]
        ) { AnyView(UhiRequestsView()) },
        // Last of the working modules: doctors, nurses and pharmacists also hold camp.queue.manage and must still open on their own desk.
        AppModule(
            id: "camp", displayName: "Camp", symbol: "tent",
            requiredPermissions: ["camp.queue.manage"], appCodes: ["Mobile-Camp"]
        ) { AnyView(CampHomeView()) },
        // Cross-cutting: nearly every role holds notes.use, so it sits after every desk and never decides where anyone lands.
        AppModule(
            id: "notes", displayName: "Notes", symbol: "note.text",
            requiredPermissions: [StickyNotes.Permission.use]
        ) { AnyView(NotesHomeView()) },
        // Phase 6 defines this module's own permission; until then the pairing roster gates the placeholder.
        module(
            "device-sync", "Device sync", "arrow.triangle.2.circlepath",
            ["devices.pairing.paired_list"], apps: ["Mobile-Admin"]),
    ]

    /// A module not on the phone yet: its home is the placeholder pointing to the web app.
    private static func module(
        _ id: String, _ name: String, _ symbol: String, _ all: [String], apps: [String]
    ) -> AppModule {
        AppModule(
            id: id, displayName: name, symbol: symbol, requiredPermissions: all, appCodes: apps
        ) {
            AnyView(
                PlaceholderModuleHome(
                    module: AppModule(
                        id: id, displayName: name, symbol: symbol, requiredPermissions: all,
                        appCodes: apps
                    ) { AnyView(EmptyView()) }))
        }
    }
}
