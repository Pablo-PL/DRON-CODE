import './styles/main.css';
import { DronGameApp } from './ui/App';

const appRoot = document.getElementById('app');
if (appRoot) {
  new DronGameApp(appRoot);
}
