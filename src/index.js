import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import morgan from 'morgan';
import dotenv from 'dotenv';
import {Customer,Product,Sale,Purchase} from './models.js';
dotenv.config();
const app=express();
const allowedOrigins = [
  'https://hfc.astrader.site',
  'http://localhost:5173',
  ...(process.env.CLIENT_URL ? process.env.CLIENT_URL.split(',').map((s) => s.trim()) : []),
];
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      return cb(null, true);
    },
  })
);
app.use(express.json({limit:'1mb'})); app.use(morgan('dev'));
const asyncHandler=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const cleanInvoice=(body)=>{
  const items=(body.items||[]).map(i=>({...i,productName:i.productName||'',total:Number(i.quantity)*Number(i.price)}));
  const subtotal=items.reduce((s,i)=>s+i.total,0), discount=Number(body.discount||0);
  const total=Math.max(0,subtotal-discount), paid=Number(body.paid||0);
  return {items,subtotal,discount,total,paid,due:Math.max(0,total-paid)};
};
app.get('/api/health',(req,res)=>res.json({ok:true}));
app.get('/api/customers',asyncHandler(async(req,res)=>{
 const customers=await Customer.find().sort({name:1}).lean();
 const sales=await Sale.find({customer:{$in:customers.map(c=>c._id)}}).select('customer total paid due').lean();
 const totals=new Map();
 for(const sale of sales){
  const key=String(sale.customer); const current=totals.get(key)||{salesTotal:0,paid:0,due:0,invoiceCount:0};
  current.salesTotal+=sale.total||0; current.paid+=sale.paid||0; current.due+=sale.due||0; current.invoiceCount++;
  totals.set(key,current);
 }
 res.json(customers.map(customer=>({...customer,...(totals.get(String(customer._id))||{salesTotal:0,paid:0,due:0,invoiceCount:0})})));
}));
app.post('/api/customers',asyncHandler(async(req,res)=>res.status(201).json(await Customer.create(req.body))));
app.put('/api/customers/:id',asyncHandler(async(req,res)=>res.json(await Customer.findByIdAndUpdate(req.params.id,req.body,{new:true,runValidators:true}))));
app.delete('/api/customers/:id',asyncHandler(async(req,res)=>{
 const linked=await Sale.exists({customer:req.params.id}); if(linked)return res.status(400).json({message:'Customer has sales invoices and cannot be deleted.'});
 await Customer.findByIdAndDelete(req.params.id); res.json({ok:true});
}));
app.get('/api/customers/:id',asyncHandler(async(req,res)=>{
 const customer=await Customer.findById(req.params.id); if(!customer)return res.status(404).json({message:'Customer not found'});
 const invoices=await Sale.find({customer:req.params.id}).sort({date:-1}); res.json({customer,invoices});
}));
app.get('/api/products',asyncHandler(async(req,res)=>res.json(await Product.find().sort({name:1}))));
app.post('/api/products',asyncHandler(async(req,res)=>res.status(201).json(await Product.create(req.body))));
app.put('/api/products/:id',asyncHandler(async(req,res)=>res.json(await Product.findByIdAndUpdate(req.params.id,req.body,{new:true,runValidators:true}))));
app.delete('/api/products/:id',asyncHandler(async(req,res)=>{
 const used=await Sale.exists({'items.product':req.params.id})||await Purchase.exists({'items.product':req.params.id});
 if(used)return res.status(400).json({message:'Product is used in invoices and cannot be deleted.'});
 await Product.findByIdAndDelete(req.params.id); res.json({ok:true});
}));
app.get('/api/sales',asyncHandler(async(req,res)=>res.json(await Sale.find().populate('customer','name phone').sort({date:-1}))));
app.post('/api/sales/:id/payment',asyncHandler(async(req,res)=>{
 const amount=Number(req.body.amount);
 if(!Number.isFinite(amount)||amount<=0)return res.status(400).json({message:'Enter a payment amount greater than zero.'});
 const sale=await Sale.findById(req.params.id);
 if(!sale)return res.status(404).json({message:'Sales invoice not found.'});
 if(amount>sale.due)return res.status(400).json({message:'Payment cannot be greater than the remaining balance.'});
 sale.paid=Number((sale.paid+amount).toFixed(2));
 sale.due=Number(Math.max(0,sale.total-sale.paid).toFixed(2));
 sale.payments.push({amount,date:req.body.date||new Date()});
 await sale.save();
 res.json(sale);
}));
app.post('/api/customers/:id/payment',asyncHandler(async(req,res)=>{
 const amount=Number(req.body.amount);
 if(!Number.isFinite(amount)||amount<=0)return res.status(400).json({message:'Enter a payment amount greater than zero.'});
 const customer=await Customer.findById(req.params.id);
 if(!customer)return res.status(404).json({message:'Customer not found.'});
 const invoices=await Sale.find({customer:customer._id,due:{$gt:0}}).sort({date:1,_id:1});
 const totalDue=Number(invoices.reduce((sum,invoice)=>sum+invoice.due,0).toFixed(2));
 if(amount>totalDue)return res.status(400).json({message:'Payment cannot be greater than the customer balance due.'});
 let remaining=Number(amount.toFixed(2)); const updated=[];
 for(const invoice of invoices){
  if(remaining<=0)break;
  const applied=Number(Math.min(invoice.due,remaining).toFixed(2));
  invoice.paid=Number((invoice.paid+applied).toFixed(2));
  invoice.due=Number(Math.max(0,invoice.total-invoice.paid).toFixed(2));
  invoice.payments.push({amount:applied,date:req.body.date||new Date()});
  await invoice.save(); updated.push(invoice); remaining=Number((remaining-applied).toFixed(2));
 }
 res.json({customer:customer._id,amount,updatedInvoices:updated.map(i=>({invoiceNo:i.invoiceNo,paid:i.paid,due:i.due}))});
}));
app.post('/api/sales',asyncHandler(async(req,res)=>{
 const data=cleanInvoice(req.body); if(!data.items.length) return res.status(400).json({message:'Add at least one product.'});
 if(data.paid>data.total)return res.status(400).json({message:'Paid amount cannot exceed invoice total.'});
 for(const item of data.items){const p=await Product.findById(item.product);if(!p)return res.status(400).json({message:'Invalid product.'});if(p.stock<item.quantity)return res.status(400).json({message:`Insufficient stock for ${p.name}.`});}
 const customer=await Customer.findById(req.body.customer);
 const doc=await Sale.create({...data,payments:data.paid>0?[{amount:data.paid,date:req.body.date||new Date()}]:[],invoiceNo:req.body.invoiceNo||`SAL-${Date.now()}`,date:req.body.date||new Date(),customer:req.body.customer||undefined,customerName:customer?.name||req.body.customerName||'Walk-in',notes:req.body.notes||''});
 for(const item of data.items) await Product.findByIdAndUpdate(item.product,{$inc:{stock:-item.quantity}});
 res.status(201).json(doc);
}));
app.get('/api/purchases',asyncHandler(async(req,res)=>res.json(await Purchase.find().sort({date:-1}))));
app.post('/api/purchases',asyncHandler(async(req,res)=>{
 const data=cleanInvoice(req.body);if(!data.items.length)return res.status(400).json({message:'Add at least one product.'});
 if(data.paid>data.total)return res.status(400).json({message:'Paid amount cannot exceed invoice total.'});
 const doc=await Purchase.create({...data,invoiceNo:req.body.invoiceNo||`PUR-${Date.now()}`,date:req.body.date||new Date(),supplier:req.body.supplier||'',notes:req.body.notes||''});
 for(const item of data.items) await Product.findByIdAndUpdate(item.product,{$inc:{stock:item.quantity}});
 res.status(201).json(doc);
}));
app.get('/api/reports',asyncHandler(async(req,res)=>{
 const from=req.query.from?new Date(req.query.from):new Date(new Date().getFullYear(),0,1);
 const to=req.query.to?new Date(req.query.to):new Date(); to.setHours(23,59,59,999);
 const range={date:{$gte:from,$lte:to}};
 const [sales,purchases]=await Promise.all([Sale.find(range),Purchase.find(range)]);
 const sum=a=>a.reduce((s,x)=>s+x.total,0), paid=a=>a.reduce((s,x)=>s+x.paid,0), due=a=>a.reduce((s,x)=>s+x.due,0);
 res.json({sales:{count:sales.length,total:sum(sales),paid:paid(sales),due:due(sales)},purchases:{count:purchases.length,total:sum(purchases),paid:paid(purchases),due:due(purchases)},salesInvoices:sales,purchaseInvoices:purchases});
}));
app.use((err,req,res,next)=>{console.error(err);res.status(err.status||500).json({message:err.code===11000?'Invoice number already exists.':err.message||'Server error'});});
const port=process.env.PORT||5000;
mongoose.connect(process.env.MONGO_URI).then(()=>app.listen(port,()=>console.log(`API running on ${port}`))).catch(e=>{console.error('MongoDB connection failed:',e.message);process.exit(1)});
