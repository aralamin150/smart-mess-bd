window.showToast = function(message,type='success'){

const toast =
document.createElement('div');

toast.innerText = message;

toast.style.position='fixed';

toast.style.top='20px';

toast.style.right='20px';

toast.style.padding='15px 25px';

toast.style.borderRadius='10px';

toast.style.color='white';

toast.style.fontWeight='bold';

toast.style.zIndex='999999';

toast.style.boxShadow=
'0 5px 15px rgba(0,0,0,0.2)';

toast.style.background =

type === 'error'

?

'#dc3545'

:

'#198754';

document.body.appendChild(toast);

setTimeout(()=>{

toast.remove();

},3000);

}