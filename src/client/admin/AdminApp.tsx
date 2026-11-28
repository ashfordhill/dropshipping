import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";
import { Admin, Resource, defaultTheme } from "react-admin";
import BrandIcon from "@mui/icons-material/Palette";
import ChecklistIcon from "@mui/icons-material/Checklist";
import MailIcon from "@mui/icons-material/Mail";
import InventoryIcon from "@mui/icons-material/Inventory2";
import LocalShippingIcon from "@mui/icons-material/LocalShipping";
import ReceiptIcon from "@mui/icons-material/Receipt";
import SearchIcon from "@mui/icons-material/TravelExplore";
import StoreIcon from "@mui/icons-material/Storefront";
import { adminFetch, dataProvider } from "./api";
import { CandidateCreate, CandidateEdit, CandidateList } from "./candidates";
import { BrandCreate, BrandEdit, BrandList } from "./brands";
import { MessageList, MessageShow } from "./messages";
import { OrderList, OrderShow } from "./orders";
import { ProductCreate, ProductEdit, ProductList } from "./products";
import { TaskList, TaskShow } from "./tasks";
import { OfferCreate, OfferEdit, OfferList, VendorCreate, VendorEdit, VendorList } from "./vendors";

// AD-02: the back office. It is its own bundle, served at /admin/ behind Cloudflare Access (AD-01). The
// router uses the URL hash, so every screen is under /admin/ and the Worker only guards that one page.

// The stock blue has too little contrast with white text for WCAG AA (4.5:1), so the back office uses a darker one.
const lightTheme = { ...defaultTheme, palette: { ...defaultTheme.palette, primary: { main: "#1a56a0" }, secondary: { main: "#57606a" } },
  // Lets a wide child (the sourcing board) scroll inside its own box instead of widening the whole page.
  components: { ...defaultTheme.components, RaLayout: { styleOverrides: { root: { minWidth: 0, maxWidth: "100vw", "& .RaLayout-appFrame, & .RaLayout-contentWithSidebar, & .RaLayout-content": { minWidth: 0 } } } } },
};

function Dashboard() {
  const [open, setOpen] = useState<number | null>(null);
  const [who, setWho] = useState<{ email: string; via: string } | null>(null);
  useEffect(() => {
    void adminFetch(`/tasks?perPage=1&filter=${encodeURIComponent(JSON.stringify({ status: "open" }))}`).then((b) => setOpen(b.total)).catch(() => setOpen(null));
    void adminFetch("/me").then(setWho).catch(() => setWho(null));
  }, []);
  return (
    <Box sx={{ p: 2 }}>
      <Typography variant="h5" component="h1" sx={{ mb: 2 }}>Back office</Typography>
      {who?.via === "development" ? <Alert severity="warning" sx={{ mb: 2 }}>Development mode: Cloudflare Access is bypassed on this server.</Alert> : null}
      <Typography sx={{ mb: 2 }}>
        {open === null ? "Loading tasks…" : open === 0 ? "No open tasks." : `${open} open ${open === 1 ? "task" : "tasks"}.`}
        {who ? ` Signed in as ${who.email}.` : ""}
      </Typography>
      <Button href="#/tasks" variant="contained">Open the task inbox</Button>
    </Box>
  );
}

export function AdminApp() {
  return (
    <Admin dataProvider={dataProvider} dashboard={Dashboard} title="Back office" theme={lightTheme} darkTheme={null} disableTelemetry>
      <Resource name="tasks" options={{ label: "Tasks" }} icon={ChecklistIcon} list={TaskList} show={TaskShow} recordRepresentation="title" />
      <Resource name="messages" options={{ label: "Messages" }} icon={MailIcon} list={MessageList} show={MessageShow} recordRepresentation="name" />
      <Resource name="orders" options={{ label: "Orders" }} icon={ReceiptIcon} list={OrderList} show={OrderShow} recordRepresentation="number" />
      <Resource name="products" options={{ label: "Products" }} icon={InventoryIcon} list={ProductList} edit={ProductEdit} create={ProductCreate} recordRepresentation="title" />
      <Resource name="vendors" options={{ label: "Vendors" }} icon={LocalShippingIcon} list={VendorList} edit={VendorEdit} create={VendorCreate} recordRepresentation="name" />
      <Resource name="offers" options={{ label: "Vendor offers" }} icon={StoreIcon} list={OfferList} edit={OfferEdit} create={OfferCreate} recordRepresentation="id" />
      <Resource name="candidates" options={{ label: "Sourcing" }} icon={SearchIcon} list={CandidateList} edit={CandidateEdit} create={CandidateCreate} recordRepresentation="title" />
      <Resource name="brands" options={{ label: "Brands" }} icon={BrandIcon} list={BrandList} edit={BrandEdit} create={BrandCreate} recordRepresentation="name" />
      <Resource name="collections" />
      <Resource name="shipping-profiles" />
    </Admin>
  );
}
