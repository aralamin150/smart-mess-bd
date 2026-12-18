export function showToast(message,type='success'){

const toast = document.createElement('div');

toast.className = `toast-box ${type}`;

toast.innerHTML = message;

document.body.appendChild(toast);

setTimeout(()=>{

toast.classList.add('show');

},100);

setTimeout(()=>{

toast.remove();

},3000);

}