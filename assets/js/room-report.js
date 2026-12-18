import { db } from "../../firebase/firebase-config.js";
import {
  collection,
  getDocs
} from "../../firebase/tenant-data.js";
import { moneyToCents } from "./report-helpers.mjs";

const roomTable = document.getElementById("roomTable");
const searchRoom = document.getElementById("searchRoom");
const roomStatus = document.getElementById("roomStatus");
const joiningDateFilter = document.getElementById("roomDate");
const errorBox = document.getElementById("roomReportError");
let members = [];

function isActive(member){
  return !member.status ||
    String(member.status).trim().toLowerCase() === "active";
}

function formatCurrency(cents){
  return `${new Intl.NumberFormat(undefined, {
    minimumFractionDigits:0,
    maximumFractionDigits:2
  }).format(cents / 100)} ৳`;
}

function createCell(value){
  const cell = document.createElement("td");
  cell.textContent = value;
  return cell;
}

function updateSummary(){
  const activeMembers = members.filter(isActive);
  const inactiveMembers = members.length - activeMembers.length;
  const assignedMembers = activeMembers.filter((member)=>member.room);
  const roomNumbers = new Set(
    assignedMembers.map((member)=>member.room)
  );
  const unassignedMembers = activeMembers.length - assignedMembers.length;
  const monthlyRentCents = activeMembers.reduce(
    (total, member)=>total + member.rentCents,
    0
  );

  document.getElementById("totalRooms").textContent = String(roomNumbers.size);
  document.getElementById("occupiedRooms").textContent = String(assignedMembers.length);
  document.getElementById("emptyRooms").textContent = String(unassignedMembers);
  document.getElementById("totalMembers").textContent = String(activeMembers.length);
  document.getElementById("totalBeds").textContent = String(inactiveMembers);
  document.getElementById("totalRent").textContent = formatCurrency(monthlyRentCents);
}

function renderMembers(){
  const search = searchRoom.value.trim().toLocaleLowerCase();
  const assignment = roomStatus.value;
  const joiningDate = joiningDateFilter.value;
  const filtered = members.filter((member)=>{
    const matchesSearch = [
      member.room,
      member.name,
      member.mobile
    ].some((value)=>value.toLocaleLowerCase().includes(search));
    const matchesAssignment =
      assignment === "all" ||
      (assignment === "assigned" && Boolean(member.room)) ||
      (assignment === "unassigned" && !member.room);
    const matchesDate =
      !joiningDate || member.joiningDate === joiningDate;
    return matchesSearch && matchesAssignment && matchesDate;
  });

  roomTable.replaceChildren();
  if(!filtered.length){
    const row = document.createElement("tr");
    const cell = createCell(members.length
      ? "No members found for the selected filters."
      : "No member records found."
    );
    cell.colSpan = 6;
    cell.className = "text-center text-muted";
    row.appendChild(cell);
    roomTable.appendChild(row);
    return;
  }

  filtered.forEach((member)=>{
    const row = document.createElement("tr");
    row.appendChild(createCell(member.room || "Unassigned"));
    row.appendChild(createCell(member.name));
    row.appendChild(createCell(member.mobile));
    row.appendChild(createCell(member.joiningDate));
    row.appendChild(createCell(formatCurrency(member.rentCents)));

    const statusCell = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = `badge ${isActive(member) ? "bg-success" : "bg-secondary"}`;
    badge.textContent = member.status || "Active";
    statusCell.appendChild(badge);
    row.appendChild(statusCell);
    roomTable.appendChild(row);
  });
}

function showLoadError(error){
  console.error("Unable to load room report:", error);
  errorBox.hidden = false;
  const label = document.createElement("span");
  label.dataset.lang = "Unable to load room report";
  const detail = document.createElement("code");
  detail.textContent = `: ${error.message}`;
  errorBox.replaceChildren(label, detail);
}

async function loadMembers(){
  try{
    const snapshot = await getDocs(collection(db, "members"));
    members = snapshot.docs.map((memberDoc)=>{
      const data = memberDoc.data();
      const rentCents = moneyToCents(
        data.rent ?? 0,
        `Member ${memberDoc.id} monthly rent`
      );

      return {
        name:String(data.name || ""),
        mobile:String(data.mobile || ""),
        room:String(data.room || "").trim(),
        joiningDate:String(data.joiningDate || ""),
        rentCents,
        status:String(data.status || "Active")
      };
    });

    updateSummary();
    renderMembers();
  }catch(error){
    showLoadError(error);
    roomTable.replaceChildren();
  }
}

searchRoom.addEventListener("input", renderMembers);
roomStatus.addEventListener("change", renderMembers);
joiningDateFilter.addEventListener("change", renderMembers);

const now = new Date();
document.getElementById("todayDate").textContent = now.toLocaleDateString();
document.getElementById("todayTime").textContent = now.toLocaleTimeString();

loadMembers();
