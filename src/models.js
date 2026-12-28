import mongoose from 'mongoose';
const { Schema, model } = mongoose;
const customerSchema = new Schema({
  name:{type:String,required:true,trim:true}, phone:{type:String,default:''},
  email:{type:String,default:''}, address:{type:String,default:''}, notes:{type:String,default:''}
},{timestamps:true});
const productSchema = new Schema({
  name:{type:String,required:true,trim:true}, sku:{type:String,default:''},
  unit:{type:String,default:'pcs'}, purchasePrice:{type:Number,default:0},
  salePrice:{type:Number,default:0}, stock:{type:Number,default:0}, lowStockAt:{type:Number,default:5}
},{timestamps:true});
const lineSchema = new Schema({
  product:{type:Schema.Types.ObjectId,ref:'Product',required:true},
  productName:String, quantity:{type:Number,required:true,min:0.001},
  price:{type:Number,required:true,min:0}, total:{type:Number,required:true}
},{_id:false});
const paymentSchema = new Schema({amount:{type:Number,required:true,min:0.01},date:{type:Date,default:Date.now}},{_id:false});
const invoiceSchema = new Schema({
  invoiceNo:{type:String,required:true,unique:true}, date:{type:Date,default:Date.now},
  customer:{type:Schema.Types.ObjectId,ref:'Customer'}, customerName:{type:String,default:''},
  items:[lineSchema], subtotal:{type:Number,required:true}, discount:{type:Number,default:0},
  total:{type:Number,required:true}, paid:{type:Number,default:0}, due:{type:Number,default:0},
  payments:{type:[paymentSchema],default:[]},
  notes:{type:String,default:''}
},{timestamps:true});
const purchaseSchema = new Schema({
  invoiceNo:{type:String,required:true,unique:true}, date:{type:Date,default:Date.now},
  supplier:{type:String,default:''}, items:[lineSchema], subtotal:{type:Number,required:true},
  discount:{type:Number,default:0}, total:{type:Number,required:true}, paid:{type:Number,default:0},
  due:{type:Number,default:0}, notes:{type:String,default:''}
},{timestamps:true});
export const Customer=model('Customer',customerSchema);
export const Product=model('Product',productSchema);
export const Sale=model('Sale',invoiceSchema);
export const Purchase=model('Purchase',purchaseSchema);
